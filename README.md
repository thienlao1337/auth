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

## License

[MIT](./LICENSE) © 2026 thienlao1337
