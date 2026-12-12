# SentinelOTP — Architecture & Threat Model

> Offline-first, hardware-backed 2FA authenticator for iOS and Android.
> No backend, no accounts, no analytics. Codes are generated on the device from secrets that never leave it unencrypted.

| | |
|---|---|
| **Status** | Phases 1–4 complete: crypto engine, encrypted vault, backup engine, lock & anti-leak guards, QR scanner, manual entry, vault home, settings, backup UI, demo mode. Not yet run on a device (see §7). |
| **Platform** | Expo SDK 58 · React Native 0.88 · Hermes · Expo Router · TypeScript `strict` |
| **Crypto primitives** | `@noble/hashes` (HMAC, SHA-1/2, PBKDF2) · `@noble/ciphers` (AES-256-GCM) · `expo-crypto` (CSPRNG) |
| **Key storage** | `expo-secure-store` → Android Keystore / iOS Keychain |

---

## 1. Design principles

1. **Offline by construction.** Nothing in the app needs the network. Backups are files the user moves themselves.
2. **Small, auditable core.** All OTP logic is pure TypeScript with no React Native imports. It runs and is tested in plain Node. Only the *primitives* (HMAC, AES-GCM, PBKDF2) come from audited libraries. Everything on top of them (Base32, HOTP truncation, TOTP time steps, URI parsing, envelope formats) is written here and covered by the RFC test vectors.
3. **Hardware holds the root key.** The vault master key is protected by the platform keystore. The encrypted vault on disk is useless without it.
4. **Plaintext is short-lived.** Decrypted secrets exist only in memory, and only while the vault is unlocked. Derived key bytes are zeroed right after use.
5. **Treat every input as hostile.** QR payloads, imported backups and deep links are parsed by strict, non-throwing parsers that return typed errors. Errors never echo secret material.
6. **Fail closed, say why.** A wrong password and a tampered file both fail authentication. The UI gets a typed reason and never partial data.

---

## 2. Layered architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│ src/app/                Expo Router routes (screens only, no logic)      │
├──────────────────────────────────────────────────────────────────────────┤
│ src/features/           vault/ · scanner/ · backup/                      │
│                         UI components, hooks, Zustand store, use-cases   │
├──────────────────────────────────────────────────────────────────────────┤
│ src/core/security/      biometric gate, privacy curtain, screen-capture  │
│                         guard, ephemeral clipboard     (Expo native APIs)│
│ src/core/storage/       VMK lifecycle (SecureStore), encrypted vault     │
│                         file I/O, backup envelope       (Expo native APIs)│
├──────────────────────────────────────────────────────────────────────────┤
│ src/core/crypto/        Base32 · HOTP · TOTP · otpauth parser · AES-GCM  │
│                         envelope helpers           (PURE TS, no RN/Expo) │
└──────────────────────────────────────────────────────────────────────────┘
                 Dependencies point DOWN only. Nothing imports `app/`.
```

**Dependency rules (enforced by review, and by Vitest, which can't load RN modules):**

- `core/crypto` imports nothing but `@noble/*`. Randomness is **injected** (`(n) => Uint8Array`), so tests can be deterministic and production uses `expo-crypto`'s CSPRNG.
- `core/storage` and `core/security` wrap native modules behind small interfaces, so feature code can be tested with fakes.
- UI components never call `SecureStore`, `FileSystem` or any crypto directly. They call feature use-cases (`unlockVault()`, `exportBackup(password)`, …).
- Feature/UI code imports the crypto core only through `src/core/crypto/index.ts`.

### Current tree (Phase 4)

```
src/
├── core/
│   ├── crypto/                 PURE TS — runs in Node and Hermes
│   │   ├── types.ts            OtpAccountParams (discriminated TOTP | HOTP), constants, guards
│   │   ├── errors.ts           Base32Error, OtpError (typed codes, no secret echo)
│   │   ├── base32.ts           RFC 4648 codec + validateBase32Secret() for live form feedback
│   │   ├── hotp.ts / totp.ts   RFC 4226 / RFC 6238, getTotpWindow() for countdowns
│   │   ├── otp.ts              generateCode(account, now), formatCode("123 456")
│   │   ├── otpauthParser.ts    strict otpauth:// parser + canonical serializer
│   │   ├── base64.ts           strict, canonical RFC 4648 Base64 (envelope fields)
│   │   ├── utf8.ts             fatal UTF-8 codec (no TextEncoder/TextDecoder dependency)
│   │   ├── aead.ts             AES-256-GCM seal/open, injected RandomBytes, AuthenticationError
│   │   ├── backupCrypto.ts     PBKDF2-SHA256 + AES-256-GCM `.sentinel` envelope v1
│   │   └── __tests__/
│   ├── storage/
│   │   ├── vaultSchema.ts      VaultAccount / VaultData + strict validator (also for imports)
│   │   ├── vaultStorage.ts     openVault() → VaultSession; ports: KeyStore, VaultFileSystem
│   │   ├── deviceVault.ts      composition root wiring the Expo adapters
│   │   ├── adapters/           secureStoreKeyStore · fileSystemVault · expoRandom  (only Expo imports)
│   │   └── __tests__/          in-memory fakes with crash injection
│   └── security/
│       ├── autoLock.ts         pure policy: timeouts, resume/background decisions, bounded suspension
│       ├── biometricGate.ts    gate outcomes + OS error mapping + user-facing messages
│       ├── clipboardGuard.ts   ephemeral clipboard (iOS OS-expiry / Android check-then-clear)
│       ├── useAutoLock.ts · useSecureScreen.ts · useAppState.ts · PrivacyCurtain.tsx
│       └── adapters/           deviceAuthGate (expo-local-authentication) · expoClipboard
├── features/
│   ├── vault/                  vaultStore.ts (Zustand) · settingsStore.ts · manualEntry.ts
│   │                           accountList.ts (search, sort, countdown tone, haptic windows)
│   │                           sampleAccounts.ts (demo mode from RFC test secrets)
│   │                           *Instance.ts / loadSampleAccounts.ts / haptics.ts (device wiring)
│   ├── scanner/                scanResult.ts (interpretScan, ScanDebouncer)
│   └── backup/                 backupService.ts (export/read), applyImport.ts (Merge / Overwrite),
│                               passwordStrength.ts, backupMessages.ts, adapters/backupFiles.ts
├── app/                        _layout (security shell, theme, Stack.Protected) · lock · index (vault home)
│                               scan · add · edit · settings · backup-export · backup-import
└── ui/                         theme (dark/light palettes, makeStyles), Button, TextField, Segmented,
                                Banner, Section rows, CountdownRing (SVG + Reanimated), Icon (SVG),
                                StrengthMeter, useNow
```

---

## 3. Key hierarchy

```mermaid
flowchart TD
    subgraph HW["Secure hardware (TEE / StrongBox · Secure Enclave-protected Keychain)"]
        KS["Platform wrapping key<br/>non-exportable, device-bound"]
    end

    subgraph SS["expo-secure-store (WHEN_UNLOCKED_THIS_DEVICE_ONLY)"]
        VMK["Vault Master Key (VMK)<br/>256-bit, CSPRNG, created on first launch"]
    end

    subgraph DISK["App sandbox · documentDirectory/vault.v1.json"]
        VAULT["Vault envelope<br/>AES-256-GCM · fresh 96-bit IV per write<br/>AAD = format + version"]
    end

    subgraph MEM["Process memory (only while unlocked)"]
        ZS["Zustand vault store<br/>decrypted accounts"]
        K["HMAC key bytes<br/>decoded per code, zeroed after use"]
    end

    subgraph BK["Portable backup · *.sentinel"]
        PW(["User backup password"])
        BKEY["Backup key, 256-bit<br/>PBKDF2-HMAC-SHA256 · 600k iters · 16-byte salt"]
        BENV["Backup envelope<br/>AES-256-GCM · header bound as AAD"]
    end

    KS -- "wraps / unwraps" --> VMK
    VMK -- "encrypts / decrypts" --> VAULT
    VAULT -- "biometric unlock → decrypt" --> ZS
    ZS -- "Base32 secret → bytes" --> K
    PW --> BKEY
    BKEY -- "encrypts / decrypts" --> BENV
    ZS -. "export (plaintext never touches disk)" .-> BENV
```

ASCII view of the same hierarchy:

```
 [Android Keystore / iOS Keychain]   hardware-protected, non-exportable wrapping key
               │ wraps
               ▼
 [VMK 256-bit]  ── expo-secure-store, this-device-only, excluded from OS backups
               │ AES-256-GCM (random 96-bit IV per write, AAD-bound header)
               ▼
 [vault.v1.json]  ── ciphertext only, in the app sandbox
               │ decrypt after biometric unlock
               ▼
 [Zustand store]  ── plaintext accounts, wiped on lock / background timeout
               │ export
               ▼
 [*.sentinel]  ── AES-256-GCM under PBKDF2-SHA256(password, salt, 600k): independent of the VMK
```

**Why two independent key chains?** The VMK is device-bound by design. It can't be exported and doesn't survive a factory reset or (on Android) an uninstall. That's what makes stolen-storage attacks useless. It also means the **password-protected backup is the only recovery path**, so the backup key is deliberately *not* derived from or wrapped by the VMK.

> **Precision note on "Secure Enclave".** iOS Keychain items are *not stored inside* the Secure Enclave. Keychain data is encrypted with class keys that the Secure Enclave Processor protects and entangles with the device UID. Only P-256 keys created with `kSecAttrTokenIDSecureEnclave` live in the SEP, and `expo-secure-store` doesn't create those. Our claim is "hardware-protected Keychain", which is accurate. On Android the wrapping key lives in the TEE, or in StrongBox where available.

### Envelope formats (implemented in Phase 2)

| | Vault at rest (`vault.v1.json`) | Portable backup (`*.sentinel`) |
|---|---|---|
| Key | VMK (random, from SecureStore) | PBKDF2-HMAC-SHA256(password, salt) |
| KDF params | — | `iterations` (default 600 000), `salt` 16 B |
| Cipher | AES-256-GCM, IV 12 B random per write, 128-bit tag | AES-256-GCM, IV 12 B random, 128-bit tag |
| AAD | `"sentinelotp-vault\|1\|AES-256-GCM"` | Canonical serialization of the whole header (format, version, KDF name + params, salt, cipher, IV) |
| Plaintext | JSON `{ schemaVersion, accounts[] }` | same JSON as the vault |
| Encoding | JSON with base64 fields | JSON with base64 fields, `"format": "sentinelotp-backup"` |

Binding the header as AAD means an attacker can't, for example, lower `iterations` or swap the salt without breaking the GCM tag. On import, KDF parameters are bounded *before* derivation (`100k ≤ iterations ≤ 10M`) so a crafted file can't freeze the app. Tests assert these rejections finish in under 50 ms, which proves no PBKDF2 ran.

Base64 fields are decoded **canonically** (no whitespace, exact padding, zero padding bits), so each byte string has exactly one valid encoding and a tampered file can't hide data in the encoding.

### Vault lifecycle and crash safety

```
openVault(deps)
 ├─ vault missing, temp complete ──► promote temp          → 'opened-recovered'
 ├─ temp present otherwise ───────► delete temp (torn write; live file wins)
 ├─ no vault, no key ─────────────► new VMK → store key → write empty vault  → 'created'
 ├─ no vault, key exists ─────────► rotate VMK (iOS Keychain outlived uninstall) → 'created-rotated-stale-key'
 ├─ vault exists, no key ─────────► VaultError KEY_MISSING (nothing is deleted)
 ├─ GCM tag fails ────────────────► VaultError TAMPERED
 ├─ decrypts but invalid schema ──► VaultError CORRUPTED
 └─ ok ───────────────────────────► VaultSession { data, save(), close() }  → 'opened'

session.save(data) = validate → seal (fresh IV) → write vault.tmp → rename over vault   (calls serialized)
session.close()    = zero the VMK; queued saves reject with LOCKED
```

The key is stored **before** the first vault is written. A crash in between leaves "key without vault", which the next launch fixes by rotating the key. The opposite order could leave a vault with no key. Every branch, including the three crash points, is covered by tests using an in-memory file system with fault injection.

---

## 4. Threat model

**Assets:** (A1) TOTP/HOTP shared secrets, (A2) the VMK, (A3) currently displayed codes, (A4) the backup file and its password.

**Adversaries:** (1) a thief with the powered-off or locked device; (2) an opportunist holding the *unlocked* phone; (3) other apps on the device (screen capture, clipboard readers, accessibility abuse); (4) anyone who gets the backup file (cloud drive, email, shared storage); (5) an attacker who gets the user to scan a crafted QR code.

| # | Threat | Vector | Mitigation | Residual risk |
|---|---|---|---|---|
| T1 | **Offline device theft** | Forensic image of app storage from a locked or seized device | Vault on disk is AES-256-GCM ciphertext only. VMK sits in Keystore/Keychain under a hardware-protected, non-exportable wrapping key. `WHEN_UNLOCKED_THIS_DEVICE_ONLY` means the key is unavailable while the device is locked and never migrates. | Device unlocked *and* app unlocked at seizure time. Hardware-level attacks on the TEE/SEP (out of scope). |
| T2 | **Opportunistic access** to an unlocked phone | Someone opens the app | Biometric gate (`expo-local-authentication`, Class 3 "strong" biometrics only, device-passcode fallback) on cold start and after the auto-lock timeout (Immediate / 30 s / 1 m / 5 m). Devices with no screen lock are refused. On lock, vault routes are unmounted (`Stack.Protected`), plaintext and the scanned-QR draft are dropped from the store, and the session zeroes the VMK. | Attacker knows the device passcode (it's the fallback). Option B (hardware-bound key) is not implemented. |
| T3 | **Screen capture / recording** | Screenshots, `MediaProjection` apps, casting, remote-support tools | `preventScreenCaptureAsync()` held for the app's lifetime from the root layout, so every screen is covered: Android `FLAG_SECURE` (blocks screenshots, recording and non-secure displays); iOS blocks recording and screenshots on iOS 13+. The `EXPO_PUBLIC_ALLOW_SCREENSHOTS` escape hatch only works when `__DEV__` is true, so it can't weaken release builds. | A second camera pointed at the screen. Older iOS versions. |
| T4 | **App-switcher snapshot leak** | OS caches a screenshot of the last frame for the multitasking UI | Three layers: (a) Android `FLAG_SECURE` blanks the Recents thumbnail; (b) iOS native `enableAppSwitcherProtectionAsync(1)` blurs *before* the OS snapshot (a JS re-render can lose that race); (c) a JS `PrivacyCurtain` rendered whenever `AppState` isn't `active`, as defense in depth. | None known with all three layers active. |
| T5 | **Clipboard sniffing** | Other apps, keyboards or cloud clipboard sync read the copied code | **iOS:** `expiresAt` = now + 30 s (the OS removes the item even while we're suspended, and we never read the pasteboard, so there's no "Allow Paste" prompt), and `localOnly` (no Universal Clipboard). **Android:** `isSensitive` (hidden from the Android 13+ clipboard preview and keyboard suggestions), plus a 30 s timer and a re-check on resume; it clears only if the clipboard still holds our code. Deliberately not cleared on lock (see ADR-12). | Clipboard managers that capture instantly. On Android, if the user never returns to the app, the code stays until another copy (it expires within ~30–90 s anyway). |
| T6 | **Backup tampering / corruption** | Modified, truncated or bit-flipped `.sentinel` file | AES-GCM authentication tag over ciphertext **and** header (AAD). Strict schema validation after decryption. Versioned format. A failed import changes nothing (decrypt, validate, then commit). | Wrong password and tampering can't be told apart (by design: no oracle). |
| T7 | **Backup brute force** | Offline guessing against a leaked `.sentinel` | PBKDF2-HMAC-SHA256 with 600 000 iterations (OWASP 2023) and a random 16-byte salt per export. Export is blocked below "Fair" by an offline strength estimator that penalises common words, keyboard/alphabet sequences, years and the `Word123!` mask (ADR-20), in addition to the 8-code-point minimum enforced by the crypto layer. KDF name and parameters are in the envelope, so they can be upgraded without breaking old files. | Weak passwords. PBKDF2 isn't memory-hard, so GPUs help attackers. A future `v2` could move to scrypt/Argon2id (both in `@noble/hashes`). |
| T8 | **Memory dumps / runtime instrumentation** | Root + Frida, heap dumps, debugger | Plaintext exists only while unlocked. The Zustand store is replaced with an empty state on lock. Decoded HMAC key bytes and intermediate MACs are `Uint8Array`s that we `.fill(0)` after use. Release builds aren't debuggable. | **Honest limit:** JS strings are immutable and garbage-collected, so Base32 secret *strings* can't be guaranteed erased. Compromised OS / root while unlocked is out of scope; root detection is bypassable and not relied on. |
| T9 | **Malicious QR code** | Spoofed issuer, parser confusion, oversized payloads | Strict hand-written parser: 4 KB cap, duplicate parameters rejected (`secret=A&secret=B`), bidi-override and zero-width characters stripped (stops `‮moc.buhtig`-style spoofing), label length cap, issuer-mismatch warning, 6/8 digits only, bounded period, and secrets never echoed in errors. | The user knowingly scans a QR from a phishing site (TOTP can't prevent real-time relay; see Out of scope). |
| T10 | **Exfiltration / supply chain** | Network calls, analytics SDKs, compromised dependency | No backend, analytics or crash-reporting SDK. Crypto dependencies are limited to audited, zero-dependency `@noble/*`. **Release builds (`SENTINEL_RELEASE=1`) remove `INTERNET` and `SYSTEM_ALERT_WINDOW` from the Android manifest**, so the OS itself prevents any network access. Legacy shared-storage permissions and `READ_MEDIA_IMAGES` (pulled in by expo-screen-capture's unused screenshot listener) are removed in all builds. Verified on the built release APK (`aapt2 dump badging`, after library manifests are merged): it requests only `CAMERA`, `USE_BIOMETRIC`, `USE_FINGERPRINT`, `VIBRATE`, `DETECT_SCREEN_CAPTURE` (expo-screen-capture) and `ACCESS_NETWORK_STATE` (camera/ML Kit libraries; it grants no network access without `INTERNET`). This matters beyond our own code: the ML Kit barcode scanner bundles Google's `datatransport` telemetry client, which the missing `INTERNET` permission stops at the OS level. | Compromised build toolchain. iOS has no install-time network permission to remove. |
| T11 | **OS backup leakage** | Android Auto Backup / iCloud restores the vault to another device | `android.allowBackup: false`, so Android never copies app data (not even ciphertext) to Google Drive. The VMK is `THIS_DEVICE_ONLY`, so a vault restored from an iOS backup to a *different* device can't be decrypted. iOS Keychain items **survive reinstall**: on first launch with a VMK but no vault file, we rotate the stale VMK. | The iOS Documents directory is included in iCloud/Finder backups as ciphertext only. It's undecryptable elsewhere, but excluding it (`NSURLIsExcludedFromBackupKey`) needs native code; tracked for hardening. |
| T12 | **Integrity: wrong codes cause lockout** | Typo'd or truncated secret, parser bug | RFC 4648/4226/6238 vectors in CI. Strict Base32 (impossible lengths and bad padding rejected, not silently truncated). Real-time validation in Manual Entry. Weak-secret warning (< 128 bits). | Device clock skew (TOTP is inherently clock-dependent). |
| T13 | **Log leakage** | Secrets in logs, crash reports or toasts | Typed errors carry positions and codes, never secret characters (covered by tests). No logging in `core/crypto`. | Developer error. Mitigated by review and tests. |
| T14 | **Exported backup left on disk** | The encrypted file outlives the share sheet in app cache | Only the encrypted envelope is ever written (never plaintext). It goes to a dedicated cache sub-directory, is deleted as soon as the share sheet returns, and the directory is swept on every app start in case of a crash (ADR-19). Picked import files are read, size-checked first (5 MiB cap) and deleted from the cache immediately. | Whatever the user does with the shared file afterwards (that's the point of a backup; T7 covers it). |

**Explicitly out of scope:** compromised OS/kernel or a jailbroken device *while unlocked*; hardware attacks on TEE/SEP; coerced biometrics; and real-time phishing relay of OTP codes, which is an inherent TOTP weakness that only origin-bound credentials (passkeys/WebAuthn) solve.

---

## 5. Architecture decision records

**ADR-1 · Pure-TS crypto core, audited primitives only.**
Hermes has no `crypto.subtle`, and native crypto modules would make the core impossible to test in Node. `@noble/hashes` and `@noble/ciphers` are audited, constant-time where it matters, have zero dependencies, and run on Hermes. *Verified in Phase 1: `expo export --platform android` bundles the core to Hermes bytecode.* Randomness is the one thing that must be native (`expo-crypto` `getRandomBytes`), and it's injected.

**ADR-2 · Hand-written `otpauth://` parser instead of `new URL()`.**
RN's URL polyfill is incomplete for custom schemes, and QR payloads are attacker-controlled. Decisions made explicit here:
- The issuer **parameter** wins over the label prefix on mismatch, with a warning. A case-only difference doesn't warn.
- The label is split on the first **literal** `:` *before* percent-decoding, falling back to `%3A`. That way issuers such as `AT&T: Wireless` round-trip, and `AWS:arn:aws:iam::1:root` keeps its colons.
- `+` means space only in the `issuer` value (form-encoding seen in the wild). It stays literal in labels.
- Unknown parameters (`image`, `color`, …) are ignored. **Duplicates are rejected.**
- `otpauth-migration://` (Google export) is rejected for now. It's a protobuf payload and may be added later as a separate importer.

**ADR-3 · Vault ciphertext in a file; only the VMK in SecureStore.**
SecureStore values can be rejected above ~2 KB on some iOS versions (documented), and a vault easily exceeds that. Storing just a 32-byte key in the keystore and the ciphertext in the sandbox scales without limit. Writes are atomic (write to a temp file, then rename) to survive crashes mid-write.

**ADR-4 · Biometric gate model** — *Accepted: option A only. Option B is not implemented; the `KeyStore` port keeps it possible later.*
- **Option A (default, matches the brief):** VMK stored `WHEN_UNLOCKED_THIS_DEVICE_ONLY`. The unlock gate is `expo-local-authentication` with device-passcode fallback. Robust: survives biometric re-enrollment, works on devices without biometrics. The gate is enforced by the app, not the keystore.
- **Option B ("strict mode", opt-in setting):** VMK stored with `requireAuthentication: true`, so the *keystore itself* refuses to release the key without a fresh biometric match. This is stronger against T8-class attackers, but per the Expo docs the key is **permanently invalidated when biometric enrollment changes**, so recovery depends on a backup. It also needs `NSFaceIDUsageDescription`.
- **Decision:** A. The VMK is stored `WHEN_UNLOCKED_THIS_DEVICE_ONLY` without `requireAuthentication`. `openVault()` is only called after the app's biometric gate (Phase 3) succeeds. Adding B later means adding a second `KeyStore` adapter; nothing else changes.

**ADR-5 · PBKDF2 parameters.**
PBKDF2-HMAC-SHA256 is required by the brief. We use 600 000 iterations (OWASP 2023) with `pbkdf2Async({ asyncTick: 10 })`, which yields to the event loop every ~10 ms so spinners and animations keep running. Measured: 600k iterations take **~0.6 s in Node** (V8 JIT). **Not yet measured on Hermes**, which has no JIT and will be several times slower. Phase 4 builds the benchmark into the product: the export screen reports how long key derivation took on the device, so the first real-device run gives the number. If it's too slow, we keep 600k and show progress rather than lower the work factor. Iterations live in the envelope, so they can change later. Passwords are NFKC-normalized so that the same password typed on different keyboards derives the same key; the 8-character minimum counts code points, not UTF-16 units.

**ADR-6 · Vitest for the core, not Jest.**
`@noble/*` v2 is ESM-only. Vitest runs ESM and TypeScript natively with no transform setup. The OTP tests run in about 0.3 s; the full suite takes about 7 s because the backup tests run real PBKDF2. Because Vitest can't load React Native, the test runner also enforces the "core has no RN imports" rule. Phase 3+ component tests may add `jest-expo` alongside it.

**ADR-7 · HOTP is first-class in the core.**
The parser and engine support counter-based accounts (`OtpAccountParams` is a discriminated union), so YubiKey-style HOTP imports don't silently fail. The UI (Phase 4) shows HOTP accounts with a "next code" action that persists `counter + 1`.

**ADR-8 · Own Base64 and UTF-8 codecs.**
`atob` accepts non-canonical input and works on Latin-1 "binary strings". `TextDecoder` replaces invalid bytes instead of failing, and its availability on Hermes depends on the version. Both codecs are a few dozen lines, fail on bad input, and are checked against RFC 4648 vectors and `TextEncoder`/`TextDecoder` in tests.

**ADR-9 · Merge semantics.**
Two accounts are duplicates when they would generate the same codes (type, secret, algorithm, digits, period); labels are ignored, so a renamed account isn't imported twice. HOTP counters are never moved backwards on merge, because that would re-issue codes a server may already have accepted. If the backup's counter is ahead, it's taken. Incoming ids that collide with a *different* account get a new id. `applyImport` is pure: it returns the new vault plus a summary, and the caller saves it.

**ADR-10 · App Store export compliance is not set automatically.**
`ios.config.usesNonExemptEncryption` is left unset. An authenticator's main function is information security, so whether the exemption applies is a legal question for the publisher, not a build default.


**ADR-11 · Devices without a screen lock are refused.**
Without a passcode, iOS's "when unlocked" data-protection class is always open and anyone holding the phone holds the vault, so the biometric gate would be theatre. The lock screen explains how to set a screen lock instead of silently opening the vault.

**ADR-12 · Clipboard is not cleared on lock.**
Copying a code and switching to the browser to paste it backgrounds the app. With "Immediate" auto-lock that locks the vault, so clearing on lock would erase the code before it's pasted. Expiry is time-based only (OS-enforced on iOS, check-then-clear on Android).

**ADR-13 · Lock removes routes, not just covers them.**
Vault screens are inside `Stack.Protected guard={unlocked}`. Locking unmounts them, so form state (a half-typed secret) and revealed HOTP codes are dropped with the components. They don't sit behind an overlay.

**ADR-14 · Auto-lock suspension for system sheets, bounded.**
On Android the camera permission dialog, Settings and share sheets background the app. Calls we start ourselves are wrapped in `withAutoLockSuspended()`. A suspension only excuses up to 2 minutes away, so leaving the app from inside a share sheet still locks it. The lock screen auto-prompts once per lock event (cold start included), because the biometric prompt itself makes the app `inactive` (iOS) or `background` (Android PIN screen); re-prompting on every foreground would trap the user in a cancel loop.

**ADR-15 · Scanned accounts go through review, via memory, not routes.**
A scan never saves directly. It parses into a `PendingDraft` held in the vault store (wiped on lock), then opens the Manual Entry screen prefilled for review, with parser warnings shown and a live code preview to compare with the website. Route params would put the secret into navigation state and deep-link history.

**ADR-16 · HOTP: persist before reveal.**
Tapping an HOTP account first saves `counter + 1`, then shows the code for the old counter. A crash after the reveal can never cause the same code to be shown twice.

**ADR-17 · Secret input hygiene.**
The secret field disables autocorrect, spell-check, autofill and content-type hints. On Android it uses `visible-password` when shown, which switches most keyboards to a non-learning layout. It's hidden by default when prefilled from a QR code. Validation reports a 1-based character position and never repeats the character.

**ADR-18 · Countdown rings are re-seeded from the wall clock.**
Each ring runs one linear UI-thread animation (Reanimated `withTiming`) from the current elapsed fraction to the end of the TOTP window, re-seeded from `Date.now()` whenever the window changes, the app returns to the foreground or the screen regains focus. There is no accumulating counter, so JS jank, a paused timer or backgrounding cannot make a ring drift from the code next to it. Codes and seconds come from one shared `useNow()` tick aligned to the second boundary, so every code with the same period rotates on the same frame. Rings stop animating when the screen isn't focused. With the OS "Reduce Motion" setting, rings step once per second instead.

**ADR-19 · Export file lifecycle.**
The share sheet needs a real file, so the encrypted envelope is written to `cache/sentinel-export/`, shared, then deleted. Some share targets read the file after the sheet closes; if deletion races them or the app dies first, the whole directory is swept on next launch. The plaintext vault is encrypted in memory and never written outside the vault file itself.

**ADR-20 · Offline password-strength estimate, not zxcvbn.**
zxcvbn's dictionaries add ~800 KB to an app whose threat model wants few dependencies. `passwordStrength.ts` estimates entropy from character classes and effective length (repeats count ¼, alphabet/digit/keyboard runs collapse), then subtracts for common words, years and the `Word123!` mask. It's intentionally conservative and only gates export (score ≥ 2 "Fair"); it never blocks *import* with an old password. Tests pin both directions: known-weak passwords are rejected and passphrases are accepted.

**ADR-21 · Demo mode uses public RFC secrets, merged like an import.**
"Load sample accounts" adds 7 accounts (GitHub, AWS Root, Cloudflare, Proton, a Key-URI example, a 60 s period and an HOTP counter) built from the RFC 6238/4226 test seeds, so reviewers can cross-check codes with any RFC-compliant tool (and the unit tests pin them to the RFC tables). Every account name ends in "(demo)". It goes through the same `applyImport` merge as a backup, so loading twice adds nothing and nothing about it is special-cased in the vault.

**ADR-22 · Dark-first theming without a UI framework.**
Two palettes and a `ThemeProvider`; components use `makeStyles(fn)`, which caches one `StyleSheet` per palette. The default is dark regardless of the system setting; Light and System are opt-in. Settings load asynchronously from SecureStore, so a light-mode user briefly sees dark at launch (behind the lock screen); that's preferred over blocking startup.

**ADR-23 · One haptic pulse per window, not per row.**
The home screen pulses once when any visible countdown window enters its last 5 s (keyed by `period:counter`, tolerant of one skipped tick), and only while the screen is focused and the app is active. Copying a code gives a success pulse. Both respect the Haptics setting.
---

## 6. Phase 1 crypto engine: behaviour reference

**Base32 (RFC 4648 §6):** lenient about *presentation*, strict about *content*.

| Input | Result |
|---|---|
| lower/mixed case, spaces, tabs, newlines, NBSP | accepted, normalized |
| missing `=` padding | accepted |
| correct `=` padding | accepted |
| wrong padding count, data after `=` | `INVALID_PADDING` (with position) |
| `0 1 8 9 - !` / non-ASCII | `INVALID_CHARACTER` (with position, character **not** echoed) |
| 1, 3 or 6 leftover characters (mod 8) | `INVALID_LENGTH`. These lengths can't come from any byte string, so they indicate a typo or truncation. |
| non-zero trailing fill bits | accepted (RFC allows it, and real issuers emit it) |
| < 128-bit secret | valid, flagged `weak` / `WEAK_SECRET` (RFC 4226 R6) |

**HOTP/TOTP:** 8-byte big-endian counter (exact up to 2^53), dynamic truncation per RFC 4226 §5.3, `SHA1 | SHA256 | SHA512`, 6 or 8 digits, period 1–300 s, optional T0. Parameters are re-validated at runtime, because accounts can come from untrusted imports where TypeScript types guarantee nothing.

**Countdown:** `getTotpWindow(Date.now(), period)` returns `{ counter, startMs, endMs, remainingMs, secondsRemaining, progress }` from the wall clock. Rings never drift, and every account with the same period rotates in the same frame.

---

## 7. Verification

| Check | Command | Result (Phase 4) |
|---|---|---|
| Unit tests (RFC vectors, crypto, storage, backup, security policies, vault store, forms, scanner) | `npm test` | 401 / 401 passing in 19 files (~7 s, mostly real PBKDF2) |
| Type check (`strict`, `noUncheckedIndexedAccess`, no `any`) | `npm run typecheck` | clean |
| Lint (`eslint-config-expo`, incl. React Compiler rules) | `npm run lint` | clean |
| Formatting (Prettier) | `npm run format:check` | clean |
| JS bundles for Android (Hermes) and iOS | `npx expo export --platform android\|ios` | build (1 721 / 1 726 modules) |
| Native config (permissions, Face ID / camera strings, backup flags) | `npx expo prebuild` in a scratch copy, dev and release variants | as intended (see T10) |

Test vectors used: RFC 4648 §10 (Base32 and Base64), RFC 4226 Appendix D (counts 0–9, including intermediate HMAC and truncated values) and RFC 4226 §5.4 (worked example), RFC 6238 Appendix B (all 18: 6 timestamps × SHA-1/256/512, plus their `T` counters), and AES-256-GCM Test Cases 13–14 from the McGrew & Viega GCM specification.

Phase 2 coverage includes: backup round-trip, 4 wrong-password variants, 8 tamper variants (ciphertext, tag, truncation, extension, salt, IV, iterations), 10 header attacks rejected before key derivation, a check that wrong-password and tamper errors are identical, every single-bit flip of a GCM ciphertext, vault create / reopen / rotate / tamper / key loss / malformed key, 3 crash points of the atomic write, save-after-lock, and Merge/Overwrite semantics including HOTP counter monotonicity.

Phase 3 coverage includes: auto-lock thresholds per timeout, clock-backwards fail-closed, bounded suspensions, clipboard expiry on both platform strategies (never clobbering a later user copy, retry after a background read is denied, iOS never reading the pasteboard), OS auth error mapping, vault store races (lock during biometric prompt, lock during decryption, concurrent unlocks), wipe-on-lock including the scanned draft, duplicate rejection, failed saves leaving memory unchanged, form validation messages, and scan classification and debouncing.

Phase 4 coverage includes: search (accent-insensitive, multi-term, never matching secrets), sorting stability, countdown tone thresholds, haptic window keys across periods, settings parsing with per-field fallback, serialized settings writes with revert on failure, password-strength verdicts for weak and strong examples, error/summary copy for every backup error code, and demo accounts reproducing RFC 6238 Appendix B (T = 59) and RFC 4226 (counter 0) codes, being schema-valid and idempotent to load.

**Not yet verified:** nothing has run on a physical device or emulator, so the UI screens (including ring smoothness, haptics, share sheet and document picker), camera scanning, biometric prompts, `FLAG_SECURE`, the iOS blur, clipboard flags and the release build without `INTERNET` are untested at runtime. Hermes is checked only by bundling, not by executing the tests on it. There are no component or end-to-end tests yet; the UI logic that can be pure is tested as pure functions.

---

## 8. Roadmap

| Phase | Scope |
|---|---|
| **1 ✅** | Threat model, layered structure, Base32 / HOTP / TOTP / otpauth parser, RFC test suite |
| **2 ✅** | `vaultStorage.ts` (VMK lifecycle, AES-256-GCM vault, atomic writes, crash recovery, stale-Keychain rotation), `backupCrypto.ts` (PBKDF2 + GCM envelope, AAD header, wrong-password and tamper tests), Merge/Overwrite import |
| **3 ✅** | Lock screen and auto-lock, privacy curtain (native iOS + JS), screen-capture guard, ephemeral clipboard, `expo-camera` QR scanner, Manual Entry with live Base32 validation, OS-enforced offline release builds |
| **4 ✅** | Vault home (search, clock-synced SVG rings, amber/red final 5 s + haptics, tap-to-copy, long-press edit/delete), Settings (auto-lock, theme, haptics, backup export/import with Merge/Overwrite preview, demo accounts), dark-first theme with light mode, on-device PBKDF2 timing in the export screen |
| Next | Run on devices and record the Hermes PBKDF2 time; Maestro E2E flows (unlock → add → copy → lock); exclude the vault from iCloud backup (`NSURLIsExcludedFromBackupKey`); backup format v2 with Argon2id; Google Authenticator `otpauth-migration` import; optional hardware-bound VMK (ADR-4 option B) |
