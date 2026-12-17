export const NETWORKS = {
  BTC: {
    name: "Bitcoin",
    icon: "/cryptos/bitcoin-btc-logo.svg",
    decimals: 8,
    chartName: "bitcoin",
    explorerAddress: (address: string) =>
      `https://www.blockchain.com/btc/address/${encodeURIComponent(address)}`,
  },
  ETH: {
    name: "Ethereum",
    icon: "/cryptos/ethereum-eth-logo.svg",
    decimals: 18,
    chartName: "ethereum",
    explorerAddress: (address: string) =>
      `https://etherscan.io/address/${encodeURIComponent(address)}`,
  },
  BNB: {
    name: "BNB Smart Chain",
    icon: "/cryptos/bnb-bnb-logo.svg",
    decimals: 18,
    chartName: "binancecoin",
    explorerAddress: (address: string) =>
      `https://bscscan.com/address/${encodeURIComponent(address)}`,
  },
  AVAX: {
    name: "Avalanche C-Chain",
    icon: "/cryptos/avalanche-avax-logo.svg",
    decimals: 9,
    chartName: "avalanche",
    explorerAddress: (address: string) =>
      `https://snowtrace.io/address/${encodeURIComponent(address)}`,
  },
  SOL: {
    name: "Solana",
    icon: "/cryptos/solana-sol-logo.svg",
    decimals: 9,
    chartName: "solana",
    explorerAddress: (address: string) =>
      `https://solscan.io/account/${encodeURIComponent(address)}`,
  },
  TRX: {
    name: "Tron",
    icon: "/cryptos/tron.svg",
    decimals: 6,
    chartName: "tron",
    explorerAddress: (address: string) =>
      `https://tronscan.org/#/address/${encodeURIComponent(address)}`,
  },
  BASE: {
    name: "Base",
    icon: "/cryptos/base-logo.svg",
    decimals: 18,
    chartName: "base",
    explorerAddress: (address: string) =>
      `https://basescan.org/address/${encodeURIComponent(address)}`,
  },
  POL: {
    name: "Polygon",
    icon: "/cryptos/polygon-matic-logo.svg",
    decimals: 18,
    chartName: "polygon",
    explorerAddress: (address: string) =>
      `https://polygonscan.com/address/${encodeURIComponent(address)}`,
  },
  ALGO: {
    name: "Algorand",
    icon: "/cryptos/algorand-algo-logo.svg",
    decimals: 6,
    chartName: "algorand",
    explorerAddress: (address: string) =>
      `https://allo.info/account/${encodeURIComponent(address)}`,
  },
  QRL: {
    name: "Quantum Resistant Ledger",
    icon: "/cryptos/qrl-logo.svg",
    decimals: 9,
    chartName: "quantum-resistant-ledger",
    explorerAddress: (address: string) =>
      `https://explorer.theqrl.org/a/${encodeURIComponent(address)}`,
  },
} as const;

export type NetworkSymbol = keyof typeof NETWORKS;

export function isNetworkSymbol(value: string): value is NetworkSymbol {
  return value in NETWORKS;
}

export function networkName(symbol: string): string {
  return isNetworkSymbol(symbol) ? NETWORKS[symbol].name : symbol;
}

export function networkIcon(symbol: string): string {
  return isNetworkSymbol(symbol)
    ? NETWORKS[symbol].icon
    : "/cryptos/walletconnect-icon.svg";
}

export function explorerAddress(symbol: string, address: string): string {
  return isNetworkSymbol(symbol) ? NETWORKS[symbol].explorerAddress(address) : "#";
}
