# Nopewallet

Nopewallet is a simple, secure, open-source, multi-chain cryptocurrency wallet built with **Next.js**, **Shadcn/UI**, and **Node.js**.  
All private keys are encrypted and stored locally in the browser, ensuring full client-side custody. Nopewallet supports **Solana**, **Ethereum**, **BNB Smart Chain**, **Tron**, **Polygon**, and **Bitcoin**, and is fully extensible with custom tokens and data sources.

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Security](#security)
- [Data & Privacy](#data--privacy)
- [Getting Started](#getting-started)
- [Usage](#usage)
- [Contribution](#contribution)
- [Roadmap](#roadmap)
- [License](#license)

---

## Features

- **Client-side key storage:** Password encryption and genuine WebAuthn PRF biometric key recovery.
- **Multi-chain support:** Solana, Ethereum, BNB, Polygon, Bitcoin.
- **Native and token transactions:** Send native coins and discovered ERC-20, SPL, and TRC-20 tokens.
- **Custom token support:** Add your own ERC-20 contracts.
- **Real-time market data:** Powered by Paynope.

---

## Architecture

Nopewallet is designed as a modular, minimal, and fully client-side application:

- **Unlock Component:**  
  Decrypts the encrypted vault in `localStorage`.  
  WebAuthn or password fallback.

- **Accounts Component:**  
  Displays addresses and balances for all supported chains.  
  Supports exporting/importing encrypted vault backups.

- **Send Component:**  
  Signs native and token transactions in the browser.  
  The server relays signed EVM and Solana transactions without receiving mnemonics or private keys.  
  Supports token metadata supplied by the balance service.

**Tech Stack:**

- Next.js for UI and routing
- Shadcn/UI for accessible and consistent components
- Node.js for optional backend services (token registry, custom APIs)
- TypeScript for type safety
- TailwindCSS for styling

---

## Security

- **100% client-side encryption:** Keys never leave the browser.
- **Web Crypto vault encryption:** AES-256-GCM with fresh 16-byte salts and 12-byte IVs.
- **Strong password derivation:** PBKDF2-HMAC-SHA256 with 600,000 iterations.
- **Genuine biometric protection:** WebAuthn is enabled only when the authenticator supplies a PRF secret used to unwrap the stored password. Unsupported platforms use password unlock.
- **Zero telemetry:** No server collects sensitive data.
- **Portable encrypted backups:** Wallet backups contain encrypted records and account metadata only. They can be restored in another browser and unlocked with the original wallet password; they do not depend on the original WebAuthn authenticator.
- **Sensitive-memory minimization:** Recovery phrases are not retained as long-lived unlocked state. Mutable crypto buffers are overwritten when no longer needed, and React or key references are cleared on lock.

JavaScript strings are immutable and cannot be guaranteed to be erased immediately from a
browser process's memory. The implementation therefore minimizes the lifetime and number
of references to sensitive values, but browsers, extensions, crash dumps, compromised
pages, and operating-system memory are outside the wallet's secure-erasure guarantee.

---

## Data & Privacy

- Nopewallet does **not** transmit any sensitive information.
- Real-time price charts and market data are powered by **Paynope**:
  - The wallet pulls data from the Paynope endpoint only.
  - You can replace the data source with your own API if desired.
  - No personal or wallet data is ever sent to Paynope or any third party.

---

## Getting Started

1. **Clone the repository**
   ```bash
   git clone https://github.com/nopewallet/nopewallet.git
   cd nopewallet
   ```

2. **Install dependencies**
   ```bash
   npm install --legacy-peer-deps
   ```

3. **Configure RPC endpoints (optional)**  
   Public RPC fallbacks are included. For production, configure dedicated endpoints with
   `ETH_RPC_URL`, `BNB_RPC_URL`, `AVAX_RPC_URL`, `BASE_RPC_URL`, `POL_RPC_URL`, and
   `SOLANA_RPC_URL`. Use `NEXT_PUBLIC_ETH_RPC_URL` and `NEXT_PUBLIC_SOLANA_RPC_URL`
   when the browser must use different read-only endpoints.

4. **Run development server**
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) to view in the browser.

5. **Build for production**
   ```bash
   npm run build
   npm start
   ```

---

## Usage

- Open the wallet in a browser.
- Unlock with WebAuthn or password.
- Add or generate addresses for any supported chain.
- Send/receive coins and tokens.
- (Optional) Connect your own data source for market prices and charts.
- Backup encrypted vault locally for safekeeping.

---

## Contribution

Contributions are welcome!

1. **Fork the repository**
2. **Create a feature branch**
   ```bash
   git checkout -b feature/my-feature
   ```
3. **Commit your changes**
   ```bash
   git commit -m 'Add feature'
   ```
4. **Push to the branch**
   ```bash
   git push origin feature/my-feature
   ```
5. **Open a Pull Request**

**Please ensure:**

- Code is formatted using Prettier
- TypeScript type safety is maintained
- No sensitive keys or credentials are committed

---

## Roadmap

- [x] Multi-chain wallet (Solana, Ethereum, BNB, Tron, Polygon, Bitcoin)
- [x] Client-side encryption & WebAuthn unlock
- [x] ERC-20 token support
- [x] Real-time charts and prices (Paynope integration)
- [ ] Browser extension version
- [ ] Additional chain integrations (e.g., Avalanche)
- [ ] Mobile-optimized interface
- [ ] Hardware wallet support

---

## License

MIT License © 2025 Nopewallet Team

