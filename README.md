# SentinelOTP

[![CI](https://github.com/thienlao1337/auth/actions/workflows/ci.yml/badge.svg)](https://github.com/thienlao1337/auth/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

An offline-first, hardware-encrypted 2FA authenticator for iOS and Android, built with Expo. It's a portfolio project focused on mobile security engineering.

- **From-scratch RFC 4648 / 4226 / 6238 engine.** Base32, HOTP, TOTP and a strict `otpauth://` parser in pure TypeScript, verified against the official test vectors.
- **Hardware-backed vault.** A 256-bit master key in Android Keystore / iOS Keychain encrypts the vault with AES-256-GCM.
- **Anti-leak guards.** Biometric lock, `FLAG_SECURE` / screen-capture blocking, an app-switcher privacy curtain, and a self-clearing clipboard.
- **Encrypted portable backups.** PBKDF2-SHA256 with AES-256-GCM, tamper detection, and a Merge / Overwrite preview before anything is imported.
- **UX details.** Clock-synced countdown rings, grouped digits, amber/red final seconds with a subtle haptic, search, dark-first theme with light mode, and a Demo Mode built from the public RFC test secrets.

See **[ARCHITECTURE.md](./ARCHITECTURE.md)** for the threat model, key hierarchy and design decisions.

## Development

```bash
npm install
npm test            # Vitest: RFC vectors + hostile-input suite
npm run typecheck   # tsc --noEmit (strict)
npm run lint        # eslint-config-expo
npm run format      # prettier
npx expo run:android   # development build (native modules require a dev build, not Expo Go)
```

To try it without real accounts: unlock, then tap **Try with sample accounts** on the empty vault (or Settings → Demo mode). The demo secrets are the public RFC 6238 / 4226 test seeds, so the codes can be cross-checked with any RFC-compliant tool (for example `oathtool`).

Screenshots and screen recording are blocked app-wide. To record a demo **in a development build only**, start Metro with `EXPO_PUBLIC_ALLOW_SCREENSHOTS=1 npx expo start`. Release builds ignore this flag.

Release builds (`eas build --profile production`) set `SENTINEL_RELEASE=1`, which removes the Android `INTERNET` permission entirely.

### Building a release APK locally

Requires JDK 17, the Android SDK (platform `android-37.0`, build-tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1) and access to Maven Central / `repo.reactnative.dev`.

```bash
SENTINEL_RELEASE=1 npx expo prebuild --platform android --clean
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
# → android/app/build/outputs/apk/release/app-release.apk
```

The template signs release builds with the debug keystore: fine for sideloading and testing, not for store distribution (use `eas build --profile production` or your own keystore for that).

## License

[MIT](./LICENSE) © 2026 thienlao1337
