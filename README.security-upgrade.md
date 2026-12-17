# Nopewallet Security Upgrade Plan

1. [Completed] Inventoried wallet generation, encrypted record formats, account indexing, and lock/unlock call sites.
2. [Completed] Added v3 envelope-encrypted Web Crypto records with AES-256-GCM and PBKDF2-HMAC-SHA256 (600,000 iterations), fresh salts, independent data/wrapping IVs, and a random 256-bit DEK per wallet.
3. [Completed] New records use v3 envelope encryption. Modern v2 records remain readable and migrate after unlock; legacy CryptoJS support remains removed.
4. [Completed] Required real passwords, rejected duplicate account names/recovery phrases, and kept recovery material out of persistent plaintext storage.
5. [Completed] Replaced credential-ID-derived biometric key recovery with WebAuthn PRF unwrapping and password fallback when PRF is unavailable.
6. [Completed] Serialized wallet crypto operations and cleared decrypted state during lock, account deletion, account switching, and send completion.
7. [Completed] Verified encryption, unlock, wrong passwords, corruption, duplicate protection, storage safety, and mocked PRF enrollment/unlock.
8. [Completed] Passed TypeScript checking and a production Next.js build; documented that real biometric use still requires a platform authenticator with WebAuthn PRF support.
9. [Completed] Added encrypted JSON backup import on both first-run wallet recovery and logged-in backup settings.
10. [Completed] Verified backup password errors, duplicate protection, v3 enforcement, unrelated-key rejection, rollback, and optional v2-compatible export.

## Wallet management follow-up

- [x] Show only a rotating balance indicator while addresses are visible.
- [x] Add backup-download progress and avoid re-encrypting every account during export.
- [x] Add account-search filtering to the account selection screen.
- [x] Replace the rename button with an inline pencil editor that saves on blur/tap outside.
- [x] Add a strongly warned complete local wallet removal action.
- [x] Show recent backup/export history and remind users to retain an offline seed-phrase copy.

## Offline balance cache

- Balance data is cached per account for offline display.
- Cached data is reduced to balances, prices, token symbols, mint/contract identifiers, and decimals.
- Public wallet addresses, mnemonics, private keys, and DEKs are not cached or exported with balances.
- Failed/offline refreshes keep the last successful snapshot and do not hide derived wallet addresses.

## Envelope encryption assessment

Envelope encryption is implemented in the version 3 record format:

- A random 256-bit data-encryption key (DEK) per wallet.
- The mnemonic encrypted with AES-256-GCM using the DEK and a fresh 12-byte IV.
- The DEK wrapped with AES-256-GCM using a KEK derived from the master password.
- PBKDF2 salt/iteration/KDF metadata and independent IVs for wrapping and wallet data.

Only ciphertext and metadata are persisted. The plaintext password, mnemonics, keys,
DEKs, and public addresses are never persisted. v2 records remain readable and are
atomically upgraded after successful unlock when storage permits. Backups default to v3
and can explicitly be exported in v2-compatible form for older installations. The WebAuthn
PRF flow recovers the password secret as before, and each account retains its own
independent DEK.
