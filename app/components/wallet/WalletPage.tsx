"use client";

import { useEffect, useRef, useState } from "react";
import * as bip39 from "bip39";
import * as bitcoin from "bitcoinjs-lib";
import * as bip32Factory from "bip32";
import { Keypair } from "@solana/web3.js";
import { ethers } from "ethers";
import { TronWeb } from 'tronweb';
import hdkey from "hdkey";
import * as ecc from '@bitcoinerlab/secp256k1';
import { derivePath } from "ed25519-hd-key";
import {
  SecureWallet,
  type QrlWalletMaterial,
} from "./secureWallet";
import {
  createQrlWallet,
  signQrlTransaction,
} from "@/lib/qrlWallet";
import {
  deriveAlgorandAccount,
} from "@/lib/algorand";
import {
  NETWORKS,
  explorerAddress,
  networkIcon,
} from "@/lib/networks";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import SendCrypto, { WalletToken } from "./SendCrypto";
import QRCode from "react-qr-code";
import CryptoChart from "../CryptoChart";
import BackupEncrypt from './BackupEncrypt';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DarkModeToggle } from '@/app/components/dark-mode-toggle';
import TickerSafeLogo from '../TickerSafeLogo';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Shield,
  Lock,
  Wallet,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  RefreshCw,
  User,
  Plus,
  Trash2,
  X,
  Settings,
  QrCode,
  History,
  Copy,
  Send,
  Fingerprint,
  ScanLine,
  Home,
  Pencil,
  Search,
  AlertTriangle,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  registerCredential,
  isWebAuthnSupported,
  authenticateWithBiometrics,
  clearBiometricCredential,
  hasBiometricCredential,
} from "@/lib/webauthnCrypto";

type BalancesResponse = {
  [symbol: string]: {
    balance: number;
    usd?: number;
    price?: number;
    trc20_tokens?: number;
    tokens?: Array<{
      symbol: string;
      balance: number;
      usd?: number;
      contract_address?: string;
      decimals?: number;
    }>;
    tokens_usd?: number;
  };
};

const TRON_USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";
const TRON_USDT_DECIMALS = 6;
const NETWORK_ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(NETWORKS).map(([symbol, network]) => [symbol, network.icon]),
);

function withKnownTokenMetadata(
  network: string,
  token: NonNullable<BalancesResponse[string]["tokens"]>[number],
) {
  if (
    network === "TRX" &&
    token.symbol.toUpperCase() === "USDT" &&
    token.contract_address?.toUpperCase() === TRON_USDT_CONTRACT.toUpperCase()
  ) {
    return {
      ...token,
      decimals: token.decimals ?? TRON_USDT_DECIMALS,
    };
  }
  return token;
}

interface WalletPageProps {
  mnemonic: string;
}

type ConnectedApp = {
  origin: string;
  name: string;
  url?: string;
  icon?: string;
  network: string;
  account: string;
  address?: string;
  connectedAt: string;
  lastUsedAt: string;
};

const CONNECTED_APPS_STORAGE_KEY = "nopewallet:connected-apps";
const BALANCE_CACHE_PREFIX = "nopewallet:balance-cache:";

type CachedBalances = {
  updatedAt: string;
  balances: BalancesResponse;
};

function safeBalanceData(
  data: BalancesResponse[string],
): BalancesResponse[string] {
  return {
    balance: data.balance,
    usd: data.usd,
    price: data.price,
    trc20_tokens: data.trc20_tokens,
    tokens: (data.tokens ?? []).map(token => ({
      symbol: token.symbol,
      balance: token.balance,
      usd: token.usd,
      contract_address: token.contract_address,
      decimals: token.decimals,
    })),
    tokens_usd: data.tokens_usd,
  };
}

function readCachedBalances(accountId?: string): BalancesResponse | null {
  if (!accountId || typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${BALANCE_CACHE_PREFIX}${accountId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedBalances>;
    if (
      !parsed.balances ||
      typeof parsed.balances !== "object" ||
      typeof parsed.updatedAt !== "string"
    ) {
      return null;
    }
    return Object.fromEntries(
      Object.entries(parsed.balances).map(([network, value]) => [
        network,
        safeBalanceData(value as BalancesResponse[string]),
      ]),
    );
  } catch {
    return null;
  }
}

function writeCachedBalances(
  accountId: string | undefined,
  balances: BalancesResponse,
): void {
  if (!accountId || typeof window === "undefined") return;
  const sanitized = Object.fromEntries(
    Object.entries(balances).map(([network, value]) => [
      network,
      safeBalanceData(value),
    ]),
  );
  const cache: CachedBalances = {
    updatedAt: new Date().toISOString(),
    balances: sanitized,
  };
  localStorage.setItem(`${BALANCE_CACHE_PREFIX}${accountId}`, JSON.stringify(cache));
}

function clearCachedBalances(accountId: string): void {
  localStorage.removeItem(`${BALANCE_CACHE_PREFIX}${accountId}`);
}

function readConnectedApps(): ConnectedApp[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(CONNECTED_APPS_STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    const apps = parsed.filter((item): item is ConnectedApp =>
        Boolean(item) &&
        typeof item.origin === "string" &&
        typeof item.name === "string" &&
        typeof item.network === "string" &&
        typeof item.account === "string",
      );
    return apps.map(({ address: _address, ...app }) => app);
  } catch {
    return [];
  }
}

function writeConnectedApps(apps: ConnectedApp[]) {
  const persistedApps = apps.map(({ address: _address, ...app }) => app);
  localStorage.setItem(CONNECTED_APPS_STORAGE_KEY, JSON.stringify(persistedApps));
}

function RequestIdentity({
  name,
  origin,
  iconUrl,
  action,
}: {
  name?: string;
  origin?: string;
  iconUrl?: string;
  action: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const displayName = name || (() => {
    if (!origin) return "This application";
    try {
      return new URL(origin).hostname;
    } catch {
      return "This application";
    }
  })();
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <div className="flex flex-col items-center text-center">
      <div className="mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
        {iconUrl && !imageFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={iconUrl}
            alt={`${displayName} logo`}
            className="h-full w-full object-contain p-2"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <span className="text-2xl font-semibold text-gray-600 dark:text-gray-200">{initial}</span>
        )}
      </div>
      <h2 className="text-xl font-semibold leading-tight">
        {displayName} wants to {action}
      </h2>
      {origin && <p className="mt-1 max-w-full break-all text-xs text-gray-500 dark:text-gray-400">{origin}</p>}
    </div>
  );
}

declare global {
  interface Window {
    nopewallet?: {
      publicKey: string;
      signMessage: (msg: string) => Promise<any>;
      signTransaction: (tx: any) => Promise<any>;
    };
    Buffer?: typeof Buffer;
  }
}

if (typeof window !== "undefined") {
  window.Buffer = Buffer;
}

export default function WalletPage({ mnemonic: initialMnemonic }: WalletPageProps) {
  const [mode, setMode] = useState<"unlock" | "create" | "import" | "dashboard" | null>(null);
  const [masterPassword, setMasterPassword] = useState("");
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [qrlStatus, setQrlStatus] = useState<string | null>(null);
  const [addresses, setAddresses] = useState<any>(null);
  const [balances, setBalances] = useState<BalancesResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [mnemonic, setMnemonic] = useState(initialMnemonic || "");
  const [accounts, setAccounts] = useState<string[]>([]);
  const [accountId, setAccountId] = useState<string | undefined>(undefined);
  const [walletName, setWalletName] = useState("");
  const [walletNameError, setWalletNameError] = useState<string | null>(null);
  const [renamingWallet, setRenamingWallet] = useState(false);
  const [editingWalletName, setEditingWalletName] = useState(false);
  const [accountSearch, setAccountSearch] = useState("");
  const [listAccounts, setListAccounts] = useState(false);
  const [newAccountId, setNewAccountId] = useState<string>("");
  const [lastOpenedAccountId, setLastOpenedAccountId] = useState<string | undefined>(undefined);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"account" | "preferences" | "security" | "backup">("account");
  const [showAccount, setShowAccount] = useState(false);
  const [selectedSymbol, setSelectedSymbol] = useState("");
  const [selectedToken, setSelectedToken] = useState<WalletToken | null>(null);
  const [selectedBalance, setSelectedBalance] = useState<number | null>(null);
  const [selectedUSD, setSelectedUSD] = useState<number | null>(null);
  const [localPassword, setLocalPassword] = useState("");
  const [revealedMnemonic, setRevealedMnemonic] = useState<string | null>(null);
  const [revealedQrlMnemonic, setRevealedQrlMnemonic] = useState<string | null>(null);
  const [localLoading, setLocalLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showQR, setShowQR] = useState(false);
  const [showSendModal, setShowSendModal] = useState(false);
  const [showIntroState, setShowIntroState] = useState<boolean>(true);
  const [showIntro, setShowIntro] = useState(true);
  const [registered, setRegistered] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [forgot, setForgot] = useState(false);
  const [connectedApps, setConnectedApps] = useState<ConnectedApp[]>([]);
  const [showSignPanel, setShowSignPanel] = useState(false);
  const [signRequest, setSignRequest] = useState<{
    origin?: string;
    network: string;
    account: string;
    address?: string;
    message: string;
    appName?: string;
    appUrl?: string;
    appIcon?: string;
    description?: string;
    nonce?: string;
    issuedAt?: string;
    requestId?: string;
    chainId?: string | number;
    allowAccountSelection?: boolean;
  } | null>(null);
  const [showConnectionPanel, setShowConnectionPanel] = useState(false);
  const [connectionRequest, setConnectionRequest] = useState<{
    event: MessageEvent;
    network: string;
    appName?: string;
    appUrl?: string;
    appIcon?: string;
    description?: string;
  } | null>(null);
  const connectionRequestIdRef = useRef<string | number | null>(null);
  const accountIdRef = useRef<string | undefined>(undefined);
  const lockedRequestRef = useRef<MessageEvent | null>(null);
  const lockedRequestAtRef = useRef(0);
  const unlockInProgressRef = useRef(false);
  const walletSessionVersionRef = useRef(0);
  const balanceRequestRef = useRef(0);
  const qrlInitTimerRef = useRef<number | null>(null);
  const addressCacheRef = useRef(new Map<string, Record<string, string>>());
  const validatedAccountsRef = useRef(new Set<string>());
  const [connectionAccountId, setConnectionAccountId] = useState<string | undefined>(undefined);
  const connectedAccountIndexRef = useRef(0);
  const [currentAccIndex, setCurrentAccIndex] = useState(0);

  function openNetworkAsset(network: string, assetBalance: number, usd?: number) {
    setSelectedSymbol(network);
    setSelectedToken(null);
    setSelectedBalance(assetBalance);
    setSelectedUSD(usd ?? null);
    setShowAccount(true);
  }

  function openTokenAsset(network: string, token: WalletToken) {
    setSelectedSymbol(network);
    setSelectedToken(token);
    setSelectedBalance(token.balance);
    setSelectedUSD(token.usd ?? null);
    setShowAccount(true);
  }

  function renderTokenAssetRow(
    network: string,
    token: NonNullable<BalancesResponse[string]["tokens"]>[number],
  ) {
    token = withKnownTokenMetadata(network, token);
    const canSend = Boolean(token.contract_address) && token.decimals !== undefined;
    const normalizedToken: WalletToken | null = canSend
      ? {
        symbol: token.symbol,
        balance: token.balance,
        usd: token.usd,
        contractAddress: token.contract_address!,
        decimals: token.decimals!,
      }
      : null;
    return (
      <div
        key={`${network}-${token.symbol}-${token.contract_address || token.balance}`}
        onClick={() => normalizedToken && openTokenAsset(network, normalizedToken)}
        className="wallet-asset-row bg-gold-cardback p-3 border border-gray-700"
        role={normalizedToken ? "button" : undefined}
        tabIndex={normalizedToken ? 0 : undefined}
        onKeyDown={event => {
          if (normalizedToken && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            openTokenAsset(network, normalizedToken);
          }
        }}
      >
        <div className="flex justify-between items-center cursor-pointer">
          <div className="flex items-center min-w-0">
            {token.symbol.toUpperCase() === "USDT" ? (
              <img
                src="/cryptos/tether-usdt-logo.svg"
                alt="USDT"
                className="w-7 h-7 mr-3 shrink-0"
              />
            ) : (
              <span className="wallet-token-icon mr-3 shrink-0" aria-hidden="true">
                {token.symbol.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <span className="align-middle font-semibold text-lg">{token.symbol}</span>
              <img
                src={NETWORK_ICONS[network]}
                alt={network}
                title={network}
                className="mt-1 h-4 w-4"
              />
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <p className="text-lg font-semibold">
              {token.balance.toLocaleString(undefined, { maximumFractionDigits: 6 })}
            </p>
            <p className="text-[12px] text-gray-400">
              {token.usd !== undefined ? `≈ $${token.usd.toFixed(2)} USD` : ""}
            </p>
          </div>
        </div>
        <p className="text-xs text-gray-500 break-all mt-3">
          <Button
            size="icon"
            variant="ghost"
            className="p-1 text-gray-500 hover:text-gray-700 h-4 w-4 mr-2"
            title={`Copy ${network} address`}
            onClick={event => {
              event.stopPropagation();
              navigator.clipboard.writeText(addresses[network]);
            }}
          >
            <Copy size={16} />
          </Button>
          <span className="font-mono">
            {addresses[network]
              ? `${addresses[network].slice(0, 6)}...${addresses[network].slice(-6)}`
              : ""}
          </span>
          {!canSend && (
            <span className="ml-2 text-amber-500">Sending unavailable: token metadata is incomplete</span>
          )}
        </p>
      </div>
    );
  }

  // Load accounts on mount
  useEffect(() => {
    const persistedApps = readConnectedApps();
    setConnectedApps(persistedApps);
    writeConnectedApps(persistedApps);
    (async () => {
      const accs = await SecureWallet.listAccounts();
      console.log("Loaded accounts:", accs);
      setAccounts(accs);

      // Try to get lastOpenedAccountId from localStorage first
      let storedId = typeof window !== "undefined" ? localStorage.getItem("lastOpenedAccountId") : null;
      let id = storedId && accs.includes(storedId)
        ? storedId
        : (lastOpenedAccountId && accs.includes(lastOpenedAccountId)
          ? lastOpenedAccountId
          : accs[0]);

      if (accs.length) {
        setAccountId(id);
        setLastOpenedAccountId(id);
        setMode("unlock");
        if (storedId !== id) {
          localStorage.setItem("lastOpenedAccountId", id ?? "");
        }
      } else {
        setAccountId(undefined);
        setLastOpenedAccountId(undefined);
        setMode("create");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setWalletName(accountId ?? "");
    setWalletNameError(null);
    accountIdRef.current = accountId;
  }, [accountId]);

  useEffect(() => {
    const refreshWhenOnline = () => {
      if (addresses && accountIdRef.current) {
        void fetchBalances(addresses, accountIdRef.current);
      }
    };
    window.addEventListener("online", refreshWhenOnline);
    return () => window.removeEventListener("online", refreshWhenOnline);
  }, [addresses]);

  function saveConnectedApp(app: ConnectedApp) {
    setConnectedApps(current => {
      const next = [
        app,
        ...current.filter(item => item.origin !== app.origin),
      ];
      writeConnectedApps(next);
      return next;
    });
  }

  function touchConnectedApp(
    origin: string,
    network: string,
    account?: string,
    address?: string,
  ) {
    setConnectedApps(current => {
      const next = current.map(app =>
        app.origin === origin
          ? {
            ...app,
            network,
            account: account || app.account,
            address: address || app.address,
            lastUsedAt: new Date().toISOString(),
          }
          : app,
      );
      writeConnectedApps(next);
      return next;
    });
  }

  function disconnectApp(origin: string) {
    setConnectedApps(current => {
      const next = current.filter(app => app.origin !== origin);
      writeConnectedApps(next);
      return next;
    });
  }

  // Helper to refresh account list
  const refreshAccounts = async () => {
    const accs = await SecureWallet.listAccounts();
    setAccounts(accs);
    if (accountId && !accs.includes(accountId)) {
      setAccountId(accs[0]);
    }
  };

  async function ensureQrlWallet(
    account: string,
    password: string,
  ): Promise<QrlWalletMaterial> {
    if (!navigator.locks) {
      throw new Error("This browser cannot safely coordinate QRL signing state.");
    }
    return navigator.locks.request(
      `nopewallet:qrl-setup:${account}`,
      async () => {
        const wallet = await SecureWallet.loadWallet(account, password);
        if (!wallet) throw new Error("Unable to unlock the wallet.");
        if (wallet.networks?.QRL) return wallet.networks.QRL;
        const qrl = await createQrlWallet();
        await SecureWallet.saveQrlWallet(account, password, qrl);
        return qrl;
      },
    );
  }

  async function deriveAddresses(
    mnemonic: string,
    qrlAddress = "",
    cacheAccount?: string,
  ) {
    const seed = await bip39.mnemonicToSeed(mnemonic);
    const bip32 = bip32Factory.default(ecc);
    const btcRoot = bip32.fromSeed(seed, bitcoin.networks.bitcoin);
    const btcChild = btcRoot.derivePath("m/84'/0'/0'/0/0");
    const btcAddress = bitcoin.payments.p2wpkh({
      pubkey: btcChild.publicKey,
      network: bitcoin.networks.bitcoin,
    }).address;

    const ethWallet = ethers.Wallet.fromMnemonic(mnemonic);
    const ethAddress = ethWallet.address;

    const solanaPath = "m/44'/501'/0'"; // Trust wallet compatible path 
    const derivedSeed = derivePath(solanaPath, seed.toString("hex")).key;
    const keypair = Keypair.fromSeed(derivedSeed);
    const solAddress = keypair.publicKey.toBase58();

    const algo = deriveAlgorandAccount(seed.toString("hex"));
    const algoAddress = algo.address;
    algo.secretKey.fill(0);

    // get the BNB, AVAX, Base
    const bnbAddress = ethWallet.address;
    const avaxAddress = ethWallet.address;
    const baseAddress = ethWallet.address;

    //get POL address
    const polAddress = ethWallet.address;

    // Tron
    const tronWeb = new TronWeb({
      fullHost: 'https://api.trongrid.io',
    });
    const root = hdkey.fromMasterSeed(seed);
    const derivationPath = "m/44'/195'/0'/0/0";
    const child = root.derive(derivationPath);
    const privateKeyHex = child?.privateKey?.toString("hex");
    const tronAddress = privateKeyHex ? tronWeb.address.fromPrivateKey(privateKeyHex) : "";

    const a = {
      BTC: btcAddress ?? "",
      ETH: ethAddress,
      SOL: solAddress,
      TRX: tronAddress.toString(),
      BNB: bnbAddress,
      AVAX: avaxAddress,
      BASE: baseAddress,
      POL: polAddress,
      ALGO: algoAddress,
      QRL: qrlAddress,
    };
    if (cacheAccount) {
      addressCacheRef.current.set(cacheAccount, a);
      validatedAccountsRef.current.add(cacheAccount);
    }
    setAddresses(a);
    return a;
  }

  function initializeQrlInBackground(
    account: string,
    password: string,
    sessionVersion: number,
  ) {
    setQrlStatus("Preparing QRL wallet...");
    if (qrlInitTimerRef.current !== null) {
      window.clearTimeout(qrlInitTimerRef.current);
    }
    qrlInitTimerRef.current = window.setTimeout(() => {
      qrlInitTimerRef.current = null;
      if (
        sessionVersion !== walletSessionVersionRef.current ||
        account !== accountIdRef.current
      ) {
        return;
      }
      void ensureQrlWallet(account, password)
        .then((qrl) => {
          if (
            sessionVersion !== walletSessionVersionRef.current ||
            account !== accountIdRef.current
          ) {
            return;
          }
          const current = addressCacheRef.current.get(account) || addresses || {};
          const next = { ...current, QRL: qrl.address };
          addressCacheRef.current.set(account, next);
          setAddresses(next);
          setQrlStatus(null);
          void fetchBalances(next, account);
        })
        .catch((error) => {
          const message = error instanceof Error
            ? error.message
            : "QRL wallet initialization failed.";
          setQrlStatus(message);
          console.warn(`QRL initialization deferred for ${account}:`, message);
        });
    }, 750);
  }

  async function fetchBalances(
    addrMap: Record<string, string>,
    targetAccountId = accountIdRef.current,
    retryPartial = true,
  ) {
    const requestId = ++balanceRequestRef.current;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setRefreshing(false);
      return;
    }
    setRefreshing(true);
    try {
      const res = await fetch("/api/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(addrMap),
      });
      const balanceText = await res.text();
      if (!res.ok) {
        throw new Error(`Failed to fetch balances (HTTP ${res.status}).`);
      }
      let results: unknown;
      try {
        results = JSON.parse(balanceText);
      } catch {
        throw new Error("The balance service returned an unavailable response.");
      }
      if (!results || typeof results !== "object") {
        throw new Error("The balance service returned invalid data.");
      }
      console.log("Fetched balances:", results);
      const formatted: any = {};
      for (const [shortChain, value] of Object.entries(results)) {
        const data = value as BalancesResponse[string];
        if (data && typeof data.balance === "number") {
          let displayBalance: string | number = data.balance;
          if (shortChain === "BTC") {
            displayBalance = (data.balance / 1e8).toFixed(8); // BTC from satoshis
          } else if (shortChain === "SOL") {
            displayBalance = data.balance;
          } else if (shortChain === "TRX") {
            displayBalance = data.balance;
          } else if (shortChain === "ALGO") {
            displayBalance = data.balance.toFixed(6);
          } else if (shortChain === "QRL") {
            displayBalance = data.balance.toFixed(9);
          } else if (shortChain === "AVAX") {
            displayBalance = (data.balance / 1e9).toFixed(9); // AVAX from nAVAX
          } else if (shortChain === "BNB") {
            displayBalance = data.balance; // BNB from wei
          } else {
            displayBalance = data.balance.toFixed(6); // Default
          }
          formatted[shortChain] = {
            ...data,
            balance: Number(displayBalance),
            tokens: (data.tokens ?? []).map(token =>
              withKnownTokenMetadata(shortChain, token)
            ),
          };
        } else {
          formatted[shortChain] = {
            ...data,
            tokens: (data.tokens ?? []).map(token =>
              withKnownTokenMetadata(shortChain, token)
            ),
          };
        }
      }
      if (
        requestId !== balanceRequestRef.current ||
        targetAccountId !== accountIdRef.current
      ) {
        return;
      }
      const previousBalances =
        readCachedBalances(targetAccountId) ??
        (requestId === balanceRequestRef.current ? balances : null) ??
        {};
      const mergedBalances = {
        ...previousBalances,
        ...formatted,
      };
      setBalances(mergedBalances);
      writeCachedBalances(targetAccountId, mergedBalances);
      if (
        retryPartial &&
        res.headers.get("X-Nopewallet-Balance-Partial") === "1"
      ) {
        const retryRequestId = requestId;
        window.setTimeout(() => {
          if (
            retryRequestId === balanceRequestRef.current &&
            targetAccountId === accountIdRef.current
          ) {
            void fetchBalances(addrMap, targetAccountId, false);
          }
        }, 15_000);
      }
    } catch (e) {
      if (requestId === balanceRequestRef.current) {
        console.info("Balance refresh unavailable; keeping cached balances.");
      }
    } finally {
      if (requestId === balanceRequestRef.current) {
        setRefreshing(false);
      }
    }
  }

  async function handleCreate() {
    setMnemonic("");
    const phrase = SecureWallet.generateMnemonic();
    setMnemonic(phrase);
  }

  // Save/Import use password to encrypt
  async function handleSave() {
    setLoading(true);
    setError(null);
    if (!masterPassword) {
      setError("Set a password to secure your wallets.");
      setLoading(false);
      return;
    }
    if (!mnemonic) {
      setError("No mnemonic to save.");
      setLoading(false);
      return;
    }
    try {
      await SecureWallet.saveMnemonic(mnemonic, masterPassword, false, newAccountId);
      const savedAccounts = await SecureWallet.listAccounts();
      const savedAccountId =
        newAccountId.trim().toLowerCase() || savedAccounts[savedAccounts.length - 1];
      setAccounts(savedAccounts);
      setAccountId(savedAccountId);
      const qrl = await ensureQrlWallet(savedAccountId, masterPassword);
      const addrMap = await deriveAddresses(
        mnemonic,
        qrl.address,
        savedAccountId,
      );
      setBalances(readCachedBalances(savedAccountId));
      setMode("dashboard");
      setMnemonic("");
      setShowMnemonic(false);
      setMasterPassword("");
      setError(null);
      void fetchBalances(addrMap, savedAccountId);
    } catch (e) {
      console.error("Unable to save the wallet securely.");
      setError((e instanceof Error ? e.message : String(e)));
    } finally {
      setLoading(false);
    }
  }

  async function handleImport() {
    setLoading(true);
    setError(null);
    if (!masterPassword) {
      setError("Set a password to secure your wallets.");
      setLoading(false);
      return;
    }
    if (!bip39.validateMnemonic(mnemonic)) {
      setError("Invalid mnemonic phrase.");
      setLoading(false);
      return;
    }
    await handleSave();
    setLoading(false);
  }

  async function handleDeleteAccount(id: string) {
    if (!window.confirm("Delete this account? This cannot be undone.")) return;
    const deletedCurrentAccount = id === accountId;

    await SecureWallet.clearMnemonic(id);
    clearCachedBalances(id);
    addressCacheRef.current.delete(id);
    validatedAccountsRef.current.delete(id);
    setConnectedApps(current => {
      const next = current.filter(app => app.account !== id);
      writeConnectedApps(next);
      return next;
    });
    await refreshAccounts();
    const remaining = await SecureWallet.listAccounts();
    if (remaining.length) {
      setAccountId(remaining[0]);
      setShowSettings(false);
      if (deletedCurrentAccount) {
        walletSessionVersionRef.current += 1;
        setUnlocked(false);
        setMnemonic("");
        setBalances(null);
        setAddresses(null);
        setMode("unlock");
      } else {
        setMode("dashboard");
      }
    } else {
      setMode("create");
    }
  }

  async function handleRenameAccount() {
    if (!accountId || renamingWallet) return;
    const requestedName = walletName.trim();
    if (!requestedName) {
      setWalletNameError("Enter a wallet name.");
      setWalletName(accountId);
      setEditingWalletName(false);
      return;
    }
    if (requestedName.toLowerCase() === accountId) {
      setWalletName(accountId);
      setEditingWalletName(false);
      return;
    }
    setRenamingWallet(true);
    setWalletNameError(null);
    try {
      const renamed = await SecureWallet.renameAccount(accountId, requestedName);
      setAccounts(current =>
        current.map(id => id === accountId ? renamed : id),
      );
      setConnectedApps(current => {
        const updated = current.map(app =>
          app.account === accountId ? { ...app, account: renamed } : app,
        );
        writeConnectedApps(updated);
        return updated;
      });
      if (lastOpenedAccountId === accountId) {
        setLastOpenedAccountId(renamed);
        localStorage.setItem("lastOpenedAccountId", renamed);
      }
      const cached = readCachedBalances(accountId);
      if (cached) {
        localStorage.setItem(
          `${BALANCE_CACHE_PREFIX}${renamed}`,
          JSON.stringify({
            updatedAt: new Date().toISOString(),
            balances: cached,
          }),
        );
        clearCachedBalances(accountId);
      }
      const cachedAddresses = addressCacheRef.current.get(accountId);
      if (cachedAddresses) {
        addressCacheRef.current.set(renamed, cachedAddresses);
        addressCacheRef.current.delete(accountId);
      }
      if (validatedAccountsRef.current.delete(accountId)) {
        validatedAccountsRef.current.add(renamed);
      }
      if (connectionAccountId === accountId) setConnectionAccountId(renamed);
      setAccountId(renamed);
      accountIdRef.current = renamed;
      setEditingWalletName(false);
    } catch (error) {
      setWalletNameError(
        error instanceof Error ? error.message : "Unable to rename wallet.",
      );
      setWalletName(accountId);
      setEditingWalletName(false);
    } finally {
      setRenamingWallet(false);
    }
  }

  async function handleRemoveAllWallets() {
    const firstWarning = window.confirm(
      "Remove every wallet and account from this browser? This permanently deletes all encrypted wallet data and settings. Make sure you have both a JSON backup and an offline seed-phrase copy first.",
    );
    if (!firstWarning) return;
    const confirmation = window.prompt(
      'Type "REMOVE" to permanently erase all Nopewallet data from this browser.',
    );
    if (confirmation !== "REMOVE") {
      setMessage("Wallet removal cancelled.");
      return;
    }
    try {
      await SecureWallet.clearAllLocalData();
      addressCacheRef.current.clear();
      validatedAccountsRef.current.clear();
      location.reload();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? `Wallet removal failed: ${error.message}`
          : "Wallet removal failed. Please try again.",
      );
    }
  }

  function logout() {
    walletSessionVersionRef.current += 1;
    setMasterPassword("");
    setLocalPassword("");
    setMnemonic("");
    setRevealedMnemonic(null);
    setRevealedQrlMnemonic(null);
    setUnlocked(false);
    setBalances(null);
    setAddresses(null);
    setShowSignPanel(false);
    setShowConnectionPanel(false);
    if (typeof window !== "undefined") {
      delete window.nopewallet;
      delete (window as any).__NOPEWALLET_CONFIRM_SIGN__;
      delete (window as any).__NOPEWALLET_CANCEL_SIGN__;
      delete (window as any).__NOPEWALLET_SELECT_SIGN_ACCOUNT__;
      delete (window as any).__NOPEWALLET_CONFIRM_CONNECTION__;
      delete (window as any).__NOPEWALLET_CANCEL_CONNECTION__;
    }
    location.reload();
  }

  // Unlock uses Password
  async function handleUnlock() {
    if (unlockInProgressRef.current) return;
    unlockInProgressRef.current = true;
    const sessionVersion = walletSessionVersionRef.current;
    setLoading(true);
    setError(null);
    // Always get the latest lastOpenedAccountId from localStorage
    const lastOpenedId = localStorage.getItem("lastOpenedAccountId") || lastOpenedAccountId;
    try {
      if (!masterPassword) {
        setError("Enter password.");
        return;
      }
      const wallet = await SecureWallet.loadWallet(lastOpenedId, masterPassword);
      if (sessionVersion !== walletSessionVersionRef.current) return;
      if (!wallet) {
        setError("Invalid password or wallet not found.");
        return;
      }
      if (wallet.networks?.QRL) {
        setQrlStatus(null);
      }
      const decrypted = wallet.mnemonic;
      const currentAccountId = lastOpenedId || accountId || "account1";
      const addrMap = await deriveAddresses(
        decrypted,
        wallet.networks?.QRL?.address || "",
        currentAccountId,
      );
      if (sessionVersion !== walletSessionVersionRef.current) return;
      setMode("dashboard");
      setBalances(readCachedBalances(lastOpenedId ?? undefined));
      setShowMnemonic(false);
      setUnlocked(true);
      setError(null);
      setMnemonic("");
      void fetchBalances(addrMap, lastOpenedId ?? undefined);
      if (!wallet.networks?.QRL) {
        initializeQrlInBackground(
          currentAccountId,
          masterPassword,
          sessionVersion,
        );
      }

      // Prepare signing functions
      if (decrypted) {
        // Derive Solana keypair for signing (as an example, you can adapt for other chains)
        const solanaPath = "m/44'/501'/0'";
        const seed = await bip39.mnemonicToSeed(decrypted);
        const derivedSeed = derivePath(solanaPath, seed.toString("hex")).key;
        const accountKeypair = Keypair.fromSeed(derivedSeed);
        const accountPublicKey = accountKeypair.publicKey.toBase58();
        derivedSeed.fill(0);
        accountKeypair.secretKey.fill(0);

        // Expose to window for dapp compatibility
        // Import nacl for signing
        const nacl = await import("tweetnacl");
        window.nopewallet = {
          publicKey: accountPublicKey,
          signMessage: async (msg: string) => {
            if (sessionVersion !== walletSessionVersionRef.current) {
              throw new Error("Wallet is locked");
            }
            const signingAccountId = accountIdRef.current;
            if (!signingAccountId) throw new Error("Wallet is locked");
            const signingMnemonic = await SecureWallet.loadMnemonic(
              signingAccountId,
              masterPassword,
            );
            if (!signingMnemonic) throw new Error("Wallet is locked");
            const signingSeed = await bip39.mnemonicToSeed(signingMnemonic);
            const signingPathSeed = derivePath(
              solanaPath,
              signingSeed.toString("hex"),
            ).key;
            const signingKeypair = Keypair.fromSeed(signingPathSeed);
            signingPathSeed.fill(0);
            signingSeed.fill(0);
            setSignRequest({
              network: "SOL",
              account: signingAccountId,
              address: accountPublicKey,
              message: msg,
              appName: "Current application",
              allowAccountSelection: false,
            });
            setShowSignPanel(true);
            return new Promise((resolve, reject) => {
              const handleSign = async () => {
                try {
                  if (sessionVersion !== walletSessionVersionRef.current) {
                    throw new Error("Wallet is locked");
                  }
                  const encoded = new TextEncoder().encode(msg);
                  const signature = nacl.sign.detached(
                    encoded,
                    signingKeypair.secretKey,
                  );
                  setShowSignPanel(false);
                  setSignRequest(null);
                  resolve(Buffer.from(signature).toString("base64"));
                } catch (e) {
                  setShowSignPanel(false);
                  setSignRequest(null);
                  reject(e);
                } finally {
                  signingKeypair.secretKey.fill(0);
                }
              };
              // Attach handlers to window for the panel to use
              (window as any).__NOPEWALLET_CONFIRM_SIGN__ = handleSign;
              (window as any).__NOPEWALLET_CANCEL_SIGN__ = () => {
                setShowSignPanel(false);
                setSignRequest(null);
                signingKeypair.secretKey.fill(0);
                reject(new Error("User rejected"));
              };
            });
          },
          signTransaction: async (tx: any) => {
            // Implement transaction signing as needed
            throw new Error("signTransaction not implemented");
          },
        };
      }

      // Update lastOpenedAccountId in state and localStorage
      setLastOpenedAccountId(lastOpenedId);
      localStorage.setItem("lastOpenedAccountId", lastOpenedId ?? "");

    } catch (e) {
      setError("Unlock failed.");
    } finally {
      unlockInProgressRef.current = false;
      setLoading(false);
    }
  }

  const handleRegister = async () => {
    if (!isWebAuthnSupported()) {
      setError("Biometric unlock is unavailable. Use password authentication.");
      return;
    }
    if (!masterPassword.trim()) {
      setError("Enter the wallet password before enabling biometric unlock.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const credential = await registerCredential(masterPassword, "Nope Wallet");
      if (credential) {
        setRegistered(true);
        setMessage("Secure biometric unlock enabled.");
        setTimeout(() => setMessage(null), 10000);
      }
    } catch (error) {
      setRegistered(false);
      setError(
        error instanceof Error
          ? error.message
          : "Biometric unlock is unavailable. Use password authentication.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBioUnlock = async () => {
    if (unlockInProgressRef.current || loading) return;
    unlockInProgressRef.current = true;
    const sessionVersion = walletSessionVersionRef.current;
    setLoading(true);
    setError(null);
    try {
      const recoveredPassword = await authenticateWithBiometrics();
      if (!recoveredPassword) {
        setError("Secure biometric unlock is unavailable. Enter your password.");
        return;
      }
      const wallet = await SecureWallet.loadWallet(accountId, recoveredPassword);
      if (sessionVersion !== walletSessionVersionRef.current) return;
      if (wallet) {
        const decrypted = wallet.mnemonic;
        setMasterPassword(recoveredPassword);
        const currentAccountId = accountId || "account1";
        const addrMap = await deriveAddresses(
          decrypted,
          wallet.networks?.QRL?.address || "",
          currentAccountId,
        );
        if (sessionVersion !== walletSessionVersionRef.current) return;
        setUnlocked(true);
        setMode("dashboard");
        setBalances(readCachedBalances(accountId));
        setShowMnemonic(false);
        setRegistered(true);
        setError(null);
        setMnemonic("");
        void fetchBalances(addrMap, accountId);
        if (!wallet.networks?.QRL) {
          initializeQrlInBackground(
            currentAccountId,
            recoveredPassword,
            sessionVersion,
          );
        }
      } else {
        setError("Secure biometric unlock could not recover the wallet key.");
      }
    } catch {
      setError("Secure biometric unlock failed. Enter your password.");
    } finally {
      unlockInProgressRef.current = false;
      setLoading(false);
    }
  };

  const handleForget = () => {
    clearBiometricCredential();
    setLastOpenedAccountId(accountId);
    setRegistered(false);
    setUnlocked(false);
    setMessage("Credential removed.");
    setTimeout(() => setMessage(null), 10000);
  };

  useEffect(() => {
    let openerOrigin: string | null = null;

    function handleMessage(ev: MessageEvent) {

      if (!ev.data || ev.data.type !== "NOPE_REQUEST") return;

      // Bind origin on first message
      if (!openerOrigin) {
        openerOrigin = ev.origin;
      } else if (ev.origin !== openerOrigin) {
        return;
      }

      const reply = (payload: any) => {
        let targetOrigin = "*";
        if (typeof openerOrigin === "string" && openerOrigin !== "null" && openerOrigin !== "") {
          targetOrigin = openerOrigin;
        } else if (typeof ev.origin === "string" && ev.origin !== "null" && ev.origin !== "") {
          targetOrigin = ev.origin;
        }
        (ev.source as Window).postMessage(payload, targetOrigin);
      };

      // wallet locked
      if (!unlocked) {
        if (lockedRequestRef.current) {
          reply({
            type: "NOPE_RESPONSE",
            id: ev.data.id,
            ok: false,
            error: "Another wallet request is already waiting for unlock",
          });
          return;
        }
        lockedRequestRef.current = ev;
        lockedRequestAtRef.current = Date.now();
        return;
      }

      const { method, params } = ev.data.payload || {};
      // Helper to derive address for a given network and account index
      // accountIndex here refers to the index of the account in localStorage/accounts array,
      // not the derivation index. So we need to load the mnemonic for that account first.
      async function getAddress(network: string, accountIndex: number) {
        // Get all accounts and their IDs
        const accs = await SecureWallet.listAccounts();
        const accId = accs[accountIndex];
        if (!accId) return "";

        // Load mnemonic for the selected account
        const mnemonicForAccount = await SecureWallet.loadMnemonic(accId, masterPassword);
        if (!mnemonicForAccount) return "";

        const seed = await bip39.mnemonicToSeed(mnemonicForAccount);

        if (network === "SOL") {
          const solanaPath = `m/44'/501'/0'`;
          const derivedSeed = derivePath(solanaPath, seed.toString("hex")).key;
          const keypair = Keypair.fromSeed(derivedSeed);
          return keypair.publicKey.toBase58();
        }
        if (network === "BTC") {
          const bip32 = bip32Factory.default(ecc);
          const btcRoot = bip32.fromSeed(seed, bitcoin.networks.bitcoin);
          // BIP84 (native segwit) path
          const btcChild = btcRoot.derivePath(`m/84'/0'/0'/0/0`);
          const btcAddress = bitcoin.payments.p2wpkh({
            pubkey: btcChild.publicKey,
            network: bitcoin.networks.bitcoin,
          }).address;
          return btcAddress ?? "";
        }
        if (network === "ETH" || network === "BNB" || network === "AVAX" || network === "BASE" || network === "POL") {
          // EVM chains use the same derivation path
          const path = `m/44'/60'/0'/0/0`;
          const wallet = ethers.Wallet.fromMnemonic(mnemonicForAccount, path);
          return wallet.address;
        }
        if (network === "TRX") {
          const root = hdkey.fromMasterSeed(seed);
          const derivationPath = `m/44'/195'/0'/0/0`;
          const child = root.derive(derivationPath);
          const privateKeyHex = child?.privateKey?.toString("hex");
          const tronWeb = new TronWeb({ fullHost: 'https://api.trongrid.io' });
          return privateKeyHex ? tronWeb.address.fromPrivateKey(privateKeyHex) : "";
        }
        if (network === "ALGO") {
          const account = deriveAlgorandAccount(seed.toString("hex"));
          const address = account.address;
          account.secretKey.fill(0);
          return address;
        }
        if (network === "QRL") {
          const qrl = await ensureQrlWallet(accId, masterPassword);
          return qrl.address;
        }
        return "";
      }

      // Helper to get keypair for signing for a given network/account
      async function getKeypair(network: string, accountMnemonic: string) {
        const seed = await bip39.mnemonicToSeed(accountMnemonic);
        if (network === "SOL") {
          const solanaPath = "m/44'/501'/0'";
          const derivedSeed = derivePath(solanaPath, seed.toString("hex")).key;
          return Keypair.fromSeed(derivedSeed);
        }
        // Add more as needed for other chains
        return null;
      }

      // Handle getPublicKey for any network/account
      if (method === "getPublicKey") {
        (async () => {
          try {
            const network = typeof params?.network === "string" ? params.network : "SOL";
            if (connectionRequestIdRef.current !== null) {
              reply({
                type: "NOPE_RESPONSE",
                id: ev.data.id,
                ok: false,
                error: "Another connection request is already pending"
              });
              return;
            }

            connectionRequestIdRef.current = ev.data.id;
            setConnectionRequest({
              event: ev,
              network,
              appName: typeof params?.dapp?.name === "string" ? params.dapp.name : undefined,
              appUrl: typeof params?.dapp?.url === "string" ? params.dapp.url : undefined,
              appIcon: typeof params?.dapp?.icon === "string" ? params.dapp.icon : undefined,
              description: typeof params?.dapp?.description === "string" ? params.dapp.description : undefined,
            });
            setConnectionAccountId(accountId);
            setShowConnectionPanel(true);

            const accountIndex = await new Promise<number>((resolve, reject) => {
              (window as any).__NOPEWALLET_CONFIRM_CONNECTION__ = resolve;
              (window as any).__NOPEWALLET_CANCEL_CONNECTION__ = () =>
                reject(new Error("User rejected the connection"));
            });

            const selectedAccountId = accounts[accountIndex];
            if (!selectedAccountId) {
              throw new Error("Selected account is not available");
            }

            const address = await getAddress(network, accountIndex);
            if (!address) {
              throw new Error("Unable to derive an address for the selected account");
            }

            const selectedMnemonic = await SecureWallet.loadMnemonic(selectedAccountId, masterPassword);
            if (!selectedMnemonic) {
              throw new Error("Unable to unlock the selected account");
            }

            setAccountId(selectedAccountId);
            setUnlocked(true);
            setLastOpenedAccountId(selectedAccountId);
            setCurrentAccIndex(accountIndex);
            connectedAccountIndexRef.current = accountIndex;
            localStorage.setItem("lastOpenedAccountId", selectedAccountId);
            localStorage.setItem("lastOpenedAccountIndex", accountIndex.toString());
            const now = new Date().toISOString();
            saveConnectedApp({
              origin: ev.origin,
              name: typeof params?.dapp?.name === "string"
                ? params.dapp.name
                : (typeof params?.dapp?.url === "string" ? params.dapp.url : ev.origin),
              url: typeof params?.dapp?.url === "string" ? params.dapp.url : undefined,
              icon: typeof params?.dapp?.icon === "string" ? params.dapp.icon : undefined,
              network,
              account: selectedAccountId,
              address,
              connectedAt: now,
              lastUsedAt: now,
            });
            console.log("getPublicKey for network:", network, "account index:", accountIndex, "address:", address);
            reply({
              type: "NOPE_RESPONSE",
              id: ev.data.id,
              ok: true,
              result: address
            });
          } catch (e: any) {
            reply({ type: "NOPE_RESPONSE", id: ev.data.id, ok: false, error: e.message });
          } finally {
            if (connectionRequestIdRef.current === ev.data.id) {
              connectionRequestIdRef.current = null;
              setShowConnectionPanel(false);
              setConnectionRequest(null);
              setConnectionAccountId(undefined);
              delete (window as any).__NOPEWALLET_CONFIRM_CONNECTION__;
              delete (window as any).__NOPEWALLET_CANCEL_CONNECTION__;
            }
          }
        })();
      }


      // Handle signMessage for any network/account
      if (method === "signMessage") {
        (async () => {
          try {
            const connectedApp = readConnectedApps().find(app => app.origin === ev.origin);
            if (!connectedApp) {
              throw new Error("This app is no longer connected. Connect it again before signing.");
            }

            const network = typeof params?.network === "string" ? params.network : "SOL";
            if (connectedApp.network !== network) {
              throw new Error(`The app is connected to ${connectedApp.network}. Connect again for ${network} before signing.`);
            }
            const messageToSign = params?.message;
            if (typeof messageToSign !== "string") {
              throw new Error("A text message is required for signing");
            }

            const accountIndex = accounts.indexOf(connectedApp.account);
            if (accountIndex < 0) {
              throw new Error("The connected account is no longer available. Connect the app again.");
            }
            const signingAccountId = accounts[accountIndex];
            if (!signingAccountId) {
              throw new Error("Connected account is unavailable");
            }

            const signingAddress = await getAddress(network, accountIndex);
            if (!signingAddress) {
              throw new Error("The connected address no longer matches this wallet account. Connect the app again.");
            }
            setSignRequest({
              origin: ev.origin,
              network,
              account: signingAccountId,
              address: signingAddress || undefined,
              message: messageToSign,
              appName: typeof params?.dapp?.name === "string" ? params.dapp.name : undefined,
              appUrl: typeof params?.dapp?.url === "string" ? params.dapp.url : undefined,
              appIcon: typeof params?.dapp?.icon === "string" ? params.dapp.icon : undefined,
              description: typeof params?.dapp?.description === "string" ? params.dapp.description : undefined,
              nonce: typeof params?.nonce === "string" ? params.nonce : undefined,
              issuedAt: typeof params?.issuedAt === "string" ? params.issuedAt : undefined,
              requestId: typeof params?.requestId === "string" ? params.requestId : undefined,
              chainId: typeof params?.chainId === "string" || typeof params?.chainId === "number"
                ? params.chainId
                : undefined,
              allowAccountSelection: false,
            });
            setShowSignPanel(true);

            const selectedSigningAccountId = await new Promise<string>((resolve, reject) => {
              (window as any).__NOPEWALLET_SELECT_SIGN_ACCOUNT__ = async (selectedAccountId: string) => {
                const selectedIndex = accounts.indexOf(selectedAccountId);
                const selectedAddress = selectedIndex >= 0
                  ? await getAddress(network, selectedIndex)
                  : "";
                setSignRequest(current => current ? {
                  ...current,
                  account: selectedAccountId,
                  address: selectedAddress || undefined,
                } : current);
              };
              (window as any).__NOPEWALLET_CONFIRM_SIGN__ = (selectedAccountId: string) => {
                setShowSignPanel(false);
                resolve(selectedAccountId);
              };
              (window as any).__NOPEWALLET_CANCEL_SIGN__ = () => { setShowSignPanel(false); reject(new Error("User rejected")); };
            });

            const selectedSigningAccount = selectedSigningAccountId || signingAccountId;
            if (selectedSigningAccount !== connectedApp.account) {
              throw new Error("Signatures must use the account originally connected to this app.");
            }
            const signingMnemonic = await SecureWallet.loadMnemonic(selectedSigningAccount, masterPassword);
            if (!signingMnemonic) {
              throw new Error("Connected account is unavailable");
            }
            const selectedSigningIndex = accounts.indexOf(selectedSigningAccount);
            const selectedSigningAddress = (selectedSigningIndex >= 0
              ? await getAddress(network, selectedSigningIndex)
              : "") || undefined;

            if (network === "SOL") {
              const keypair = await getKeypair("SOL", signingMnemonic);
              const nacl = await import("tweetnacl");
              const encoded = new TextEncoder().encode(messageToSign);
              const signature = nacl.sign.detached(encoded, keypair!.secretKey);
              reply({
                type: "NOPE_RESPONSE",
                id: ev.data.id,
                ok: true,
                result: Buffer.from(signature).toString("base64")
              });
              touchConnectedApp(ev.origin, network, selectedSigningAccount, selectedSigningAddress);
            } else if (network === "ETH" || network === "BNB" || network === "AVAX" || network === "BASE" || network === "POL") {
              const path = "m/44'/60'/0'/0/0";
              const wallet = ethers.Wallet.fromMnemonic(signingMnemonic, path);
              const signature = await wallet.signMessage(messageToSign);
              reply({
                type: "NOPE_RESPONSE",
                id: ev.data.id,
                ok: true,
                result: signature
              });
              touchConnectedApp(ev.origin, network, selectedSigningAccount, selectedSigningAddress);
            } else if (network === "ALGO") {
              const seed = await bip39.mnemonicToSeed(signingMnemonic);
              const account = deriveAlgorandAccount(seed.toString("hex"));
              try {
                const nacl = await import("tweetnacl");
                const signature = nacl.sign.detached(
                  new TextEncoder().encode(messageToSign),
                  account.secretKey,
                );
                reply({
                  type: "NOPE_RESPONSE",
                  id: ev.data.id,
                  ok: true,
                  result: Buffer.from(signature).toString("base64"),
                });
                touchConnectedApp(
                  ev.origin,
                  network,
                  selectedSigningAccount,
                  selectedSigningAddress,
                );
              } finally {
                account.secretKey.fill(0);
                seed.fill(0);
              }
            } else if (network === "BTC") {
              // For BTC, signMessage is not standard, but you can implement if needed
              reply({
                type: "NOPE_RESPONSE",
                id: ev.data.id,
                ok: false,
                error: "BTC signMessage not implemented"
              });
            } else if (network === "TRX") {
              // For TRX, signMessage is not standard, but you can implement if needed
              reply({
                type: "NOPE_RESPONSE",
                id: ev.data.id,
                ok: false,
                error: "TRX signMessage not implemented"
              });
            } else if (network === "QRL") {
              if (params?.purpose !== "wallet-auth") {
                throw new Error(
                  "QRL XMSS signing is limited to wallet authentication requests.",
                );
              }
              if (!navigator.locks) {
                throw new Error("This browser cannot safely coordinate QRL signatures.");
              }
              if (!selectedSigningAddress) {
                throw new Error("The connected QRL address is unavailable.");
              }
              const proof = await navigator.locks.request(
                `nopewallet:qrl-auth:${selectedSigningAddress}`,
                async () => {
                  const wallet = await SecureWallet.loadWallet(
                    selectedSigningAccount,
                    masterPassword,
                  );
                  const qrl = wallet?.networks?.QRL;
                  if (!qrl || qrl.address !== selectedSigningAddress) {
                    throw new Error("The connected QRL wallet is unavailable.");
                  }
                  const stateResponse = await fetch(
                    `/api/qrl?address=${encodeURIComponent(qrl.address)}`,
                    { cache: "no-store" },
                  );
                  const state = await stateResponse.json() as {
                    nextOtsIndex?: number;
                    otsFound?: boolean;
                    error?: string;
                  };
                  if (
                    !stateResponse.ok ||
                    !state.otsFound ||
                    typeof state.nextOtsIndex !== "number"
                  ) {
                    throw new Error(
                      state.error || "Unable to verify the QRL signing index.",
                    );
                  }
                  const reserved = await SecureWallet.reserveQrlOts(
                    selectedSigningAccount,
                    masterPassword,
                    state.nextOtsIndex,
                  );
                  const reservation =
                    reserved.reservations[reserved.reservations.length - 1];
                  if (!reservation) {
                    throw new Error("Unable to reserve a QRL OTS index.");
                  }
                  const encoded = new TextEncoder().encode(messageToSign);
                  let signed;
                  try {
                    signed = await signQrlTransaction({
                      hexSeed: qrl.hexSeed,
                      otsIndex: reservation.index,
                      hashable: encoded,
                    });
                  } finally {
                    encoded.fill(0);
                  }
                  await SecureWallet.updateQrlReservation(
                    selectedSigningAccount,
                    masterPassword,
                    reservation.index,
                    {
                      status: "consumed",
                    },
                  );
                  return {
                    signature: signed.signatureHex,
                    publicKey: qrl.publicKey,
                    otsIndex: reservation.index,
                    scheme: "XMSS",
                  };
                },
              );
              reply({
                type: "NOPE_RESPONSE",
                id: ev.data.id,
                ok: true,
                result: proof,
              });
              touchConnectedApp(
                ev.origin,
                network,
                selectedSigningAccount,
                selectedSigningAddress,
              );
            } else {
              reply({
                type: "NOPE_RESPONSE",
                id: ev.data.id,
                ok: false,
                error: "Unsupported network"
              });
            }
          } catch (e: any) {
            setShowSignPanel(false);
            reply({ type: "NOPE_RESPONSE", id: ev.data.id, ok: false, error: e.message });
          } finally {
            setSignRequest(null);
            delete (window as any).__NOPEWALLET_CONFIRM_SIGN__;
            delete (window as any).__NOPEWALLET_CANCEL_SIGN__;
            delete (window as any).__NOPEWALLET_SELECT_SIGN_ACCOUNT__;
          }
        })();
      }
    }

    window.addEventListener("message", handleMessage);

    // wallet ready
    if (window.opener) {
      window.opener.postMessage({ type: "NOPE_READY" }, "*");
    }

    if (unlocked && lockedRequestRef.current) {
      const pendingRequest = lockedRequestRef.current;
      lockedRequestRef.current = null;
      const isFresh = Date.now() - lockedRequestAtRef.current < 5 * 60 * 1000;
      lockedRequestAtRef.current = 0;
      if (isFresh) {
        queueMicrotask(() => handleMessage(pendingRequest));
      }
    }

    return () => window.removeEventListener("message", handleMessage);
  }, [unlocked]);



  return (
    <div className="wallet-app w-full min-h-screen flex items-center justify-center p-3 pb-32 sm:p-6 sm:pb-32">

      {mode !== "dashboard" && (
        <>
          {/* {accounts.length > 0 && AccountSelector} */}
          {mode === "unlock" && (
            <Card className="wallet-auth-card bg-gold-cardside w-full max-w-lg border border-gray-800 backdrop-blur-md">
              <CardHeader className="wallet-auth-header flex flex-row items-center justify-between">
                <div className="wallet-auth-tools flex flex-row items-center gap-2">
                  <DarkModeToggle />
                  <Home size={16} className="cursor-pointer" onClick={() => {
                    setShowIntro(true);
                    // location.reload();
                  }} />
                </div>
                <TickerSafeLogo showText={false} size={48} className="mx-auto" colorClass="text-gray-700 dark:text-white" />
                <div className="wallet-auth-brand">
                  <span className="wallet-eyebrow">Your self-custody wallet</span>
                  <CardTitle className="text-2xl sm:text-3xl">
                    Welcome back
                  </CardTitle>
                  <p>Unlock your wallet to access your accounts and connected apps.</p>
                </div>
              </CardHeader>
              <CardContent className="wallet-auth-content">
                <div className="card space-y-4 text-center flex flex-col items-center justify-center">
                  <form
                    className="w-full mx-auto flex flex-col items-center justify-center"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleUnlock();
                    }}
                  >
                    <div className="flex w-full items-center gap-3">
                      <Input
                        type={showMnemonic ? "text" : "password"}
                        placeholder="Enter password"
                        value={masterPassword}
                        onChange={(e) => setMasterPassword(e.target.value)}
                        className="wallet-password-input border-gray-700 w-full"
                      />
                      <button
                        type="button"
                        onClick={handleBioUnlock}
                        className="wallet-biometric-button"
                        aria-label="Unlock with biometrics"
                        title="Unlock with biometrics"
                      >
                        <Fingerprint className="w-5 h-5" />
                      </button>
                    </div>
                    <Button
                      type="submit"
                      disabled={loading || !masterPassword}
                      className="wallet-primary-action w-full mt-4"
                    >
                      {loading ? (
                        <Loader2 className="animate-spin mr-2" size={16} />
                      ) : (
                        "Unlock Wallet"
                      )}
                    </Button>
                    <div className="w-full flex flex-col items-center mt-4">
                      <Button
                        type="button"
                        variant="outline"
                        className="wallet-secondary-action w-full mb-2"
                        onClick={() => {
                          setMode("create");
                          setMnemonic("");
                          setError(null);
                          setNewAccountId("");
                        }}
                      >
                        <Plus size={16} className="mr-2" /> Create New Wallet
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        onClick={() => {
                          setMode("import");
                          setMnemonic("");
                          setError(null);
                          setNewAccountId("");
                        }}
                      >
                        <LogOut size={16} className="mr-2" /> Import Existing Wallet
                      </Button>
                      <div className="wallet-recovery text-xs mt-4">
                        <a href="#" onClick={() => setForgot(true)}>Forgot your password? You can <span className="font-semibold">reset</span> by removing all wallets from this device.</a>
                        <br />
                        {forgot && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="mt-2"
                            onClick={() => {
                              if (window.confirm("This will remove all wallets from this device. Make sure you have your recovery phrases backed up. Continue?")) {
                                //
                                localStorage.clear();
                                setAccounts([]);
                                setAccountId(undefined);
                                setLastOpenedAccountId(undefined);
                                setMode("create");
                                setMnemonic("");
                                setError(null);
                              }
                            }}
                          >
                            Remove All Wallets
                          </Button>
                        )}
                      </div>
                    </div>
                  </form>
                </div>
                <div className="flex flex-col justify-center mt-4">
                  {error && <div className="text-red-400 text-sm mt-3 text-center">{error}</div>}
                  <div className="wallet-security-note mt-5">
                    <Shield size={14} />
                    Your keys stay encrypted on this device
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
      {(mode === "create" || mode === "import") && (
        <Card
          className="wallet-setup-card bg-gold-cardside w-full max-w-2xl p-3 border border-gray-800 rounded-2xl shadow-xl backdrop-blur-md"
        >
          <CardHeader className="flex flex-row items-center justify-between mt--[-20px]">
            <TickerSafeLogo showText={false} colorClass='text-zinc-600 dark:text-gray-400' />

            <CardTitle className="flex-1 flex items-center justify-center gap-2 text-xl">
              {/* {mode === "create" ? <Shield size={20} /> : <Lock size={20} />} */}
            </CardTitle>
            <div className="flex items-center ml-auto gap-2">
              <DarkModeToggle />
              <X
                size={22}
                className="text-gray-600 cursor-pointer"
                onClick={async () => {
                  const accs = await SecureWallet.listAccounts();
                  if (accs.length > 0) {
                    setListAccounts(true);
                    setMnemonic("");
                    setError(null);
                    setMode(null);
                  } else {
                    setShowIntroState(true);
                    setMode(null);
                    location.reload();
                  }
                }}
              />
            </div>
          </CardHeader>
          <CardContent className="w-full h-full p-0 m-0">
            <div className="flex justify-center items-center my-6 flex-col gap-2">
              <span className="wallet-eyebrow">{mode === "create" ? "Create securely" : "Restore access"}</span>
              <span className="text-lg font-semibold">
                {mode === "create" ? "Create New Wallet" : "Import Wallet"}
              </span>
            </div>
            <form
              className="bg-gold-card space-y-4 text-center p-4 mt-16"
              onSubmit={(event) => {
                event.preventDefault();
                if (mode === "create" && !mnemonic) {
                  handleCreate();
                } else {
                  void (mode === "import" ? handleImport() : handleSave());
                }
              }}
            >
              {mode === "create" && (
                <p className="bg-gold-cardback p-4 text-sm text-gray-700 dark:text-gray-200">Start with making your first account. Prepare a pen and paper to securely write down your recovery phrase.</p>
              )}
              <Input
                placeholder="Account name e.g. Account 1"
                value={newAccountId}
                onChange={e => setNewAccountId(e.target.value)}
                className="border-gray-700 "
              />
              {mode === "create" && !mnemonic && (
                <div className="flex flex-col items-center">
                  <Button
                    type="submit"
                    className="w-full md:w-auto bg-blue-600 hover:bg-blue-700 "
                  >
                    <Plus size={16} className="mr-2" /> Create New Wallet
                  </Button>
                  <Button type="button" className="w-full md:w-auto mt-2" onClick={() => setMode("import")}>
                    <LogOut size={16} className="mr-2" /> Import Existing Wallet
                  </Button>
                </div>
              )}
              {(mnemonic || mode === "import") && (
                <>
                  {mode === "import" && (
                        <>
                          <Input
                            placeholder="Enter mnemonic phrase"
                            value={mnemonic}
                            onChange={e => setMnemonic(e.target.value)}
                            className="border-gray-700 "
                          />
                          <div className="border-t border-gray-700 pt-4 text-left">
                            <BackupEncrypt
                              showExport={false}
                              onImported={async () => {
                                const importedAccounts = await SecureWallet.listAccounts();
                                setAccounts(importedAccounts);
                                const selectedId = importedAccounts[0];
                                if (!selectedId) return;
                                setAccountId(selectedId);
                                setLastOpenedAccountId(selectedId);
                                localStorage.setItem("lastOpenedAccountId", selectedId);
                                setMnemonic("");
                                setMasterPassword("");
                                setMode("unlock");
                                setError(null);
                              }}
                            />
                          </div>
                          <div className="text-xs text-gray-500">or import using a recovery phrase below</div>
                        </>
                  )}
                  {mode === "create" && (
                    <p className="bg-gold-cardback p-4 text-gray-700 text-sm dark:text-gray-200">
                      This is your wallet recovery phrase. Write it down and keep it in a safe place.
                    </p>
                  )}
                  <div className="w-full grid grid-cols-3 gap-2">
                    {mnemonic.split(" ").map((word, idx) => (
                      <div key={idx} className="flex items-center gap-1 rounded px-2 py-1 text-sm md:text-lg">
                        <span className="text-gray-400">{idx + 1}.</span>
                        <span className="font-mono">{word}</span>
                      </div>
                    ))}
                  </div>
                  <p className="bg-gold-cardback p-4 text-gray-700 text-sm dark:text-gray-200">
                    You will need the password to unlock your wallet and recover your accounts.
                    If you forget the password we cannot help you.
                    If you lose your recovery phrase, your assets will be lost forever and we cannot help you.
                  </p>
                  {typeof window !== "undefined" && isWebAuthnSupported() && hasBiometricCredential() ? (
                    <div className="flex items-center gap-2">
                      <Input
                        type={showMnemonic ? "text" : "password"}
                        placeholder="Password (used for all your accounts)"
                        value={masterPassword}
                        onChange={(e) => setMasterPassword(e.target.value)}
                        className="border-gray-700 dark:border-gray-400 pr-10"
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        className="absolute right-10 top-2 text-gray-400"
                        tabIndex={-1}
                        type="button"
                        onClick={() => setShowMnemonic((prev) => !prev)}
                      >
                        {showMnemonic ? <EyeOff size={16} /> : <Eye size={16} />}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        className="flex items-center gap-2"
                        onClick={handleBioUnlock}
                      >
                        <Fingerprint size={16} />
                        Unlock with Biometrics
                      </Button>

                    </div>
                  ) : (
                    <>
                      <div className="relative flex items-center">
                        <Input
                          type={showMnemonic ? "text" : "password"}
                          placeholder="Password (used for all your accounts)"
                          value={masterPassword}
                          onChange={(e) => setMasterPassword(e.target.value)}
                          className="border-gray-700 dark:border-gray-400 pr-10"
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          className="absolute right-10 top-2 text-gray-400"
                          tabIndex={-1}
                          type="button"
                          onClick={() => setShowMnemonic((prev) => !prev)}
                        >
                          {showMnemonic ? <EyeOff size={16} /> : <Eye size={16} />}
                        </Button>
                      </div>
                      <div className="flex items-center gap-2 justify-center">
                        <input
                          type="checkbox"
                          onChange={async (e) => {
                            if (e.target.checked) {
                              await handleRegister();
                            } else {
                              handleForget();
                            }
                          }}
                          id="biometric-enable"
                          className="accent-blue-600 w-4 h-4"
                          disabled={loading}
                        />
                        <label htmlFor="biometric-enable" className="text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
                          Enable Biometrics
                        </label>
                      </div>
                    </>
                  )}
                  <Button
                    type="submit"
                    className="w-full md:w-auto bg-green-600 hover:bg-green-700 "
                  >
                    {loading ? (
                      <Loader2 className="animate-spin mr-2" size={16} />
                    ) : mode === "import" ? "Import Wallet" : "Save Wallet"}
                  </Button>
                </>
              )}
              {error && <div className="text-red-400 text-sm mt-3">{error}</div>}
            </form>
            <div className="h-16" />
          </CardContent>
        </Card>
      )}

      {showSignPanel && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-gold-cardback max-h-[90vh] overflow-y-auto p-6 rounded-2xl shadow-lg w-11/12 max-w-md">
            <RequestIdentity
              name={signRequest?.appName}
              origin={signRequest?.origin || signRequest?.appUrl}
              iconUrl={signRequest?.appIcon}
              action="sign a message"
            />
            <p className="mt-4 text-center text-sm text-gray-600 dark:text-gray-300">
              Review the request carefully. Your signature proves ownership of this account without sharing your private key.
            </p>
            {signRequest && (
              <div className="mb-4 mt-5 space-y-3 text-sm">
                <div className="rounded border border-gray-300/40 p-3 space-y-1">
                  {signRequest.appName && (
                    <div>
                      <span className="font-semibold">Application: </span>
                      {signRequest.appName}
                    </div>
                  )}
                  {signRequest.origin && (
                    <div className="break-all">
                      <span className="font-semibold">Origin: </span>
                      {signRequest.origin}
                    </div>
                  )}
                  {signRequest.appUrl && signRequest.appUrl !== signRequest.origin && (
                    <div className="break-all">
                      <span className="font-semibold">Website: </span>
                      {signRequest.appUrl}
                    </div>
                  )}
                  <div>
                    <span className="font-semibold">Network: </span>
                    {signRequest.network}
                  </div>
                  <div>
                    <div className="font-semibold mb-1">Account</div>
                    <Select
                      value={signRequest.account}
                      disabled={!signRequest.allowAccountSelection}
                      onValueChange={(value) => {
                        (window as any).__NOPEWALLET_SELECT_SIGN_ACCOUNT__?.(value);
                      }}
                    >
                      <SelectTrigger className="w-full border-gray-300/40">
                        <SelectValue placeholder="Select account" />
                      </SelectTrigger>
                      <SelectContent>
                        {accounts.map(acc => (
                          <SelectItem key={acc} value={acc}>
                            {acc.charAt(0).toUpperCase() + acc.slice(1)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {signRequest.address && (
                    <div className="break-all">
                      <span className="font-semibold">Address: </span>
                      {signRequest.address}
                    </div>
                  )}
                  <div>
                    <span className="font-semibold">Signing method: </span>
                    {signRequest.network === "SOL" || signRequest.network === "ALGO"
                      ? "Ed25519"
                      : ["ETH", "BNB", "AVAX", "BASE", "POL"].includes(signRequest.network)
                        ? "EIP-191 personal message"
                        : signRequest.network === "QRL"
                          ? "XMSS (consumes one OTS index)"
                        : "Not supported"}
                  </div>
                  {signRequest.nonce && (
                    <div className="break-all">
                      <span className="font-semibold">Nonce: </span>
                      <span className="font-mono">{signRequest.nonce}</span>
                    </div>
                  )}
                  {signRequest.issuedAt && (
                    <div className="break-all">
                      <span className="font-semibold">Issued at: </span>
                      {signRequest.issuedAt}
                    </div>
                  )}
                  {signRequest.chainId !== undefined && (
                    <div>
                      <span className="font-semibold">Chain ID: </span>
                      {signRequest.chainId}
                    </div>
                  )}
                  {signRequest.requestId && (
                    <div className="break-all">
                      <span className="font-semibold">Request ID: </span>
                      <span className="font-mono">{signRequest.requestId}</span>
                    </div>
                  )}
                  {signRequest.description && <div>{signRequest.description}</div>}
                </div>
                <div>
                  <div className="flex justify-between gap-3 mb-1">
                    <span className="font-semibold">Full message</span>
                    <span className="text-xs opacity-70">
                      {new TextEncoder().encode(signRequest.message).length} bytes
                    </span>
                  </div>
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded border border-gray-300/40 p-3 font-mono text-xs">
                    {signRequest.message}
                  </pre>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  This signature does not submit a transaction or transfer funds.
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  (window as any).__NOPEWALLET_CANCEL_SIGN__();
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  (window as any).__NOPEWALLET_CONFIRM_SIGN__(signRequest?.account);
                }}
              >
                Sign message
              </Button>
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <Card className="wallet-workspace bg-gold-cardside w-full sm:p-0 border border-gray-800 backdrop-blur-md rounded-none">
          <CardContent className="wallet-settings card min-h-[700px] p-0 space-y-5">
            <div className="wallet-page-header flex justify-between items-center p-4">
              {/* Far left aligned */}
              <div className="flex-1 flex justify-start items-center">
                <span className="font-semibold text-2xl">Settings</span>
              </div>
              {/* Middle aligned */}
              <div className="flex-1 flex justify-center items-center">
                {/* Place your middle content here, e.g. a title */}

              </div>
              {/* Right aligned */}
              <div className="flex-1 flex justify-end items-center">
                <X size={22} onClick={() => {
                  setShowSettings(false);
                  setRevealedMnemonic(null);
                  setRevealedQrlMnemonic(null);
                  setLocalPassword("");
                }} className="text-gray-600 cursor-pointer" />

              </div>
            </div>
            <div className="wallet-settings-tabs px-4 pt-4">
              {[
                ["account", "Account & Apps"],
                ["preferences", "Preferences"],
                ["security", "Security"],
                ["backup", "Backup"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={settingsTab === value ? "active" : ""}
                  onClick={() => {
                    if (value !== "security") {
                      setRevealedMnemonic(null);
                      setRevealedQrlMnemonic(null);
                      setLocalPassword("");
                    }
                    setSettingsTab(value as typeof settingsTab);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="wallet-settings-panel space-y-6 p-4 mt-4">
              {/* 1. List accounts with remove option */}
              <div className={settingsTab === "account" ? "" : "hidden"}>
                <h4 className="font-semibold mb-2 text-lg">Account</h4>
                <ul className="space-y-2">
                  {accountId && (
                    <li className="flex items-center justify-between bg-gray-100 dark:bg-gray-800 rounded px-3 py-2">
                      <span className="font-mono text-sm">
                        {accountId ? accountId.charAt(0).toUpperCase() + accountId.slice(1) : "Default"}
                      </span>
                      <div className="flex items-center gap-2">
                        {accounts.length > 1 && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-red-500"
                            onClick={() => handleDeleteAccount(accountId)}
                            title="Delete account"
                          >
                            <Trash2 size={16} />
                          </Button>
                        )}
                      </div>
                    </li>
                  )}
                </ul>
                {accountId && (
                  <div className="mt-4 space-y-2">
                    <p className="text-sm font-medium">Wallet name</p>
                    {editingWalletName ? (
                      <Input
                        id="wallet-name"
                        value={walletName}
                        onChange={event => {
                          setWalletName(event.target.value);
                          setWalletNameError(null);
                        }}
                        placeholder="Enter wallet name"
                        disabled={renamingWallet}
                        className="border-gray-700 max-w-sm"
                        autoFocus
                        onFocus={event => event.currentTarget.select()}
                        onBlur={() => void handleRenameAccount()}
                        onKeyDown={event => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            event.currentTarget.blur();
                          }
                          if (event.key === "Escape") {
                            event.preventDefault();
                            setWalletName(accountId);
                            setEditingWalletName(false);
                            setWalletNameError(null);
                          }
                        }}
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{accountId}</span>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7"
                          title="Change wallet name"
                          onClick={() => {
                            setWalletName(accountId);
                            setEditingWalletName(true);
                            setWalletNameError(null);
                          }}
                        >
                          <Pencil size={14} />
                        </Button>
                        {renamingWallet && <Loader2 size={14} className="animate-spin" />}
                      </div>
                    )}
                    {walletNameError && (
                      <p className="text-xs text-red-500">{walletNameError}</p>
                    )}
                  </div>
                )}
              </div>
              <div className={settingsTab === "account" ? "" : "hidden"}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <div>
                    <h4 className="font-semibold text-lg">Connected Apps</h4>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Apps that have received access to one of your public addresses.
                    </p>
                  </div>
                  {connectedApps.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="shrink-0 text-red-500"
                      onClick={() => {
                        if (window.confirm("Disconnect all apps from this wallet? They will need your approval before connecting again.")) {
                          setConnectedApps([]);
                          writeConnectedApps([]);
                          setMessage("All connected apps were disconnected.");
                          setTimeout(() => setMessage(null), 10000);
                        }
                      }}
                    >
                      Disconnect all
                    </Button>
                  )}
                </div>
                {connectedApps.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-gray-300 p-4 text-sm text-gray-500 dark:border-gray-700 dark:text-gray-400">
                    No apps connected yet. New apps will appear here after you approve a connection.
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {connectedApps.map(app => (
                      <li
                        key={app.origin}
                        className="rounded-xl border border-gray-200 bg-gray-50 p-3 dark:border-gray-700 dark:bg-gray-800"
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white dark:border-gray-600 dark:bg-gray-900">
                            {app.icon ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={app.icon}
                                alt={`${app.name} logo`}
                                className="h-full w-full object-contain p-1.5"
                                onError={event => {
                                  event.currentTarget.style.display = "none";
                                }}
                              />
                            ) : (
                              <span className="text-lg font-semibold">
                                {app.name.charAt(0).toUpperCase()}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold">{app.name}</div>
                            <div className="break-all text-xs text-gray-500 dark:text-gray-400">
                              {app.origin}
                            </div>
                            <div className="mt-2 grid gap-1 text-xs">
                              <div><span className="font-semibold">Network:</span> {app.network}</div>
                              <div><span className="font-semibold">Account:</span> {app.account}</div>
                              <div className="break-all">
                                <span className="font-semibold">Address:</span> {app.address || "Available after unlock"}
                              </div>
                              <div className="text-gray-500 dark:text-gray-400">
                                Last used {new Date(app.lastUsedAt).toLocaleString()}
                              </div>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="shrink-0 text-red-500"
                            onClick={() => {
                              if (window.confirm(`Disconnect ${app.name}? It will need your approval before connecting again.`)) {
                                disconnectApp(app.origin);
                                setMessage(`${app.name} was disconnected.`);
                                setTimeout(() => setMessage(null), 10000);
                              }
                            }}
                          >
                            Disconnect
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {/* Enable and Disable showIntro - Default Page login or intro */}
              <div className={settingsTab === "preferences" ? "" : "hidden"}>
                <h4 className="font-semibold mb-2 text-lg">First Page</h4>
                <div className="flex items-center gap-2">
                  <Button
                    variant={localStorage.getItem("showIntro") === "false" ? "secondary" : "outline"}
                    className="flex items-center gap-2"
                    onClick={() => {
                      const current = localStorage.getItem("showIntro");
                      if (current === "true") {
                        localStorage.setItem("showIntro", "false");
                        setShowIntroState(false);
                      } else {
                        localStorage.setItem("showIntro", "true");
                        setShowIntroState(true);
                      }
                    }}
                  >
                    <Eye size={16} />
                    {showIntroState ? "Homepage" : "Login Screen"}
                  </Button>
                  <span className="ml-2 text-xs text-gray-500">
                    ({typeof window !== "undefined" && localStorage.getItem("showIntro") === "false"
                      ? "Now Login screen appears first"
                      : "Now Homepage appears after login"})
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">Enable or disable the homepage on login.</p>
              </div>

              {/* 2. Enable fingerprint login option */}
              <div className={settingsTab === "security" ? "" : "hidden"}>
                <h4 className="font-semibold mb-2 text-lg">Biometric Login</h4>

                {typeof window !== "undefined" && hasBiometricCredential() ? (
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="destructive" onClick={handleForget}>
                      Remove Biometric
                    </Button> <span className="text-[12px] text-gray-300 dark:text-gray-500">Enabled</span>
                  </div>
                ) : (
                  <Button type="button" onClick={handleRegister}>
                    Enable Biometric Login
                  </Button>
                )}

                {message && <div className="text-green-400 text-sm mt-2">{message}</div>}
              </div>

              {/* 4. Show mnemonic for selected account */}
              <div className={settingsTab === "security" ? "" : "hidden"}>
                <h4 className="font-semibold mb-2 text-lg">Backup Phrase</h4>
                <div className="flex flex-col gap-2">
                  <div className="relative">
                    <Input
                      type={showMnemonic ? "text" : "password"}
                      placeholder="Enter password"
                      value={localPassword}
                      onChange={e => setLocalPassword(e.target.value)}
                      className="border-gray-700"
                    />
                    <Button
                      size="sm"
                      variant="ghost"
                      className="absolute right-2 top-2 text-gray-400"
                      tabIndex={-1}
                      type="button"
                      onClick={() => setShowMnemonic((prev) => !prev)}
                    >
                      {showMnemonic ? <EyeOff size={16} /> : <Eye size={16} />}
                    </Button>
                  </div>
                  <Button
                    className="w-fit"
                    onClick={async () => {
                      setLocalLoading(true);
                      setLocalError(null);
                      try {
                        if (!localPassword) {
                          setLocalError("Enter password.");
                          return;
                        }
                        const decrypted = await SecureWallet.loadMnemonic(accountId, localPassword);
                        if (!decrypted) {
                          setLocalError("Invalid password.");
                          return;
                        }
                        setRevealedMnemonic(decrypted);
                        setLocalPassword(""); // Clear after use
                      } catch (e) {
                        setError("Failed to unlock mnemonic.");
                        setLocalError("Failed to unlock mnemonic.");
                      } finally {
                        setLocalLoading(false);
                      }
                    }}
                    disabled={localLoading || !localPassword}
                  >
                    {localLoading ? <Loader2 className="animate-spin mr-2" size={16} /> : "Reveal Phrase"}
                  </Button>
                  {localError && <div className="text-red-400 text-xs">{localError}</div>}
                  {revealedMnemonic && (
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs bg-black text-white rounded p-3">
                      {revealedMnemonic.split(" ").map((word, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <span className="text-gray-400">{idx + 1}.</span>
                          <span className="font-mono">{word}</span>
                        </div>
                      ))}
                      <Button className="w-auto text-sm" onClick={() => setRevealedMnemonic(null)}>
                        Hide Phrase
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div className={settingsTab === "security" ? "" : "hidden"}>
                <h4 className="font-semibold mb-2 text-lg">QRL Recovery Phrase</h4>
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    QRL uses independent XMSS recovery material. The standard 12-word
                    wallet phrase does not recreate the QRL account. Store this phrase
                    offline and never use the same QRL seed in another active wallet.
                  </p>
                  <Button
                    className="mt-3"
                    type="button"
                    disabled={localLoading || !localPassword}
                    onClick={async () => {
                      setLocalLoading(true);
                      setLocalError(null);
                      try {
                        const wallet = await SecureWallet.loadWallet(
                          accountId,
                          localPassword,
                        );
                        if (!wallet?.networks?.QRL) {
                          throw new Error(
                            wallet
                              ? "This account does not yet have QRL recovery material."
                              : "Invalid password.",
                          );
                        }
                        setRevealedQrlMnemonic(wallet.networks.QRL.mnemonic);
                        setLocalPassword("");
                      } catch (error) {
                        setLocalError(
                          error instanceof Error
                            ? error.message
                            : "Unable to unlock QRL recovery material.",
                        );
                      } finally {
                        setLocalLoading(false);
                      }
                    }}
                  >
                    Reveal QRL Recovery Phrase
                  </Button>
                  {revealedQrlMnemonic && (
                    <div className="mt-3 rounded bg-black p-3 text-xs text-white">
                      <p className="break-words font-mono">{revealedQrlMnemonic}</p>
                      <Button
                        className="mt-3 text-sm"
                        onClick={() => setRevealedQrlMnemonic(null)}
                      >
                        Hide QRL Recovery Phrase
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              <div className={settingsTab === "security" ? "" : "hidden"}>
                <div className="rounded-lg border border-red-500/50 bg-red-500/10 p-4">
                  <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                    <AlertTriangle size={18} />
                    <h4 className="font-semibold">Danger zone</h4>
                  </div>
                  <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">
                    This permanently removes every encrypted wallet, connected app,
                    biometric record, backup history item, and local setting from this
                    browser. It cannot be undone.
                  </p>
                  <p className="mt-2 text-xs font-medium text-amber-600 dark:text-amber-400">
                    Download a JSON backup and write every recovery phrase offline first.
                  </p>
                  <Button
                    type="button"
                    variant="destructive"
                    className="mt-3"
                    onClick={handleRemoveAllWallets}
                  >
                    Remove all wallets and accounts
                  </Button>
                </div>
              </div>


              <div className={settingsTab === "backup" ? "" : "hidden"}>
                <h4 className="font-semibold mb-2 text-lg">Encrypted Wallet Backup & Restore</h4>
                <BackupEncrypt
                  currentPassword={masterPassword}
                  onImported={refreshAccounts}
                />
              </div>


            </div>
          </CardContent>
        </Card>
      )}

      {showAccount && (
        <Card className="wallet-workspace bg-gold-cardside w-full sm:p-0 border border-gray-800 backdrop-blur-md rounded-none">
          <CardContent className="wallet-detail card min-h-[700px] p-0 space-y-5">
            <div className="wallet-detail-header flex items-center justify-between p-4">
              <div className="flex items-center">
                {selectedToken && selectedToken.symbol.toUpperCase() !== "USDT" ? (
                  <span className="wallet-token-icon mr-2" aria-hidden="true">
                    {selectedToken.symbol.slice(0, 1).toUpperCase()}
                  </span>
                ) : (
                  <img
                    src={
                      selectedToken?.symbol.toUpperCase() === "USDT"
                        ? "/cryptos/tether-usdt-logo.svg"
                        : networkIcon(selectedSymbol)
                    }
                    alt={selectedToken?.symbol || selectedSymbol}
                    title={selectedToken?.symbol || selectedSymbol}
                    className="w-8 h-8 mr-2 inline-block align-middle"
                  />
                )}
                <span className="align-middle text-lg font-semibold">
                  {selectedToken?.symbol || selectedSymbol}
                  {selectedToken && (
                    <span className="ml-2 inline-flex rounded-full bg-gray-200 px-2 py-0.5 dark:bg-gray-700">
                      <img
                        src={NETWORK_ICONS[selectedSymbol]}
                        alt={selectedSymbol}
                        title={selectedSymbol}
                        className="inline-block h-3.5 w-3.5"
                      />
                    </span>
                  )}
                </span>
              </div>
              <X size={22} onClick={() => { setShowAccount(false); }} className="text-gray-600 cursor-pointer" />
            </div>
            <div className="wallet-chart-shell flex flex-col items-center mt-2 gap-1">
              <div className="w-full"><CryptoChart cryptoId={selectedSymbol} /></div>
            </div>
            <div className="wallet-detail-balance flex flex-col items-center mt-2 gap-1">
              <div className="flex items-center gap-2 max-h-[50px] min-h-[50px]">
                <span
                  className="text-lg text-gray-900 dark:text-white font-semibold"
                  style={{ minWidth: selectedBalance !== null ? `${selectedBalance.toString().length}ch` : "6ch", display: "inline-block" }}
                >
                  <span className="mr-2">{selectedToken?.symbol || selectedSymbol}</span>
                  {showMnemonic ? (
                    selectedBalance !== null ? selectedBalance : "Loading..."
                  ) : (
                    // Render same number of dots as balance digits for consistent width
                    selectedBalance !== null
                      ? "•".repeat(selectedBalance.toString().length)
                      : "••••••"
                  )}
                </span>
                <button
                  type="button"
                  className="ml-1 text-gray-500 hover:text-gray-700"
                  onClick={() => setShowMnemonic((prev) => !prev)}
                >
                  {showMnemonic ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <div className="text-md text-gray-500">
                {showMnemonic && selectedUSD !== null ? `$${selectedUSD.toFixed(2)}` : ""}
              </div>
              <div className="text-xs text-gray-400">Balance</div>
            </div>
            <div className="wallet-detail-actions mt-6 grid grid-cols-3 gap-3 px-4">
              <Button className="wallet-action-button" onClick={() => setShowQR(true)}>
                <QrCode className="mr-2 h-4 w-4" /> Receive
              </Button>


              <Button className="wallet-action-button" onClick={() => setShowSendModal(true)}>
                <Send className="ml-2 mr-2 h-4 w-4" /> Send
              </Button>

              <Button
                className="wallet-action-button"
                asChild
              >
                <a
                  href={explorerAddress(selectedSymbol, addresses[selectedSymbol])}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <History className="ml-2 mr-2 h-4 w-4" /> Activity
                </a>
              </Button>

            </div>
            <div className="h-16" />
            {showSendModal && (
              <SendCrypto
                accountId={accountId || ""}
                chain={selectedSymbol}
                fromAddress={addresses[selectedSymbol]}
                balance={selectedBalance || 0}
                token={selectedToken}
                onSuccess={(txid) => {
                  console.log("TX success:", txid);
                  fetchBalances(addresses);
                }}
                onClose={() => setShowSendModal(false)}
              />
            )}
            <Dialog open={showQR} onOpenChange={setShowQR}>
              <DialogContent className="wallet-receive-modal bg-gold-cardside w-full max-w-md text-center text-black dark:text-white">
                <DialogHeader>
                  <DialogTitle>
                    Receive {selectedToken?.symbol || selectedSymbol}
                  </DialogTitle>
                  <DialogDescription>
                    Only send {selectedToken?.symbol || selectedSymbol} on the {selectedSymbol} network to this address.
                    <br />
                    Sending unsupported coins or tokens may result in permanent loss.
                    <br />
                    <span className="font-semibold">
                      Network: {selectedSymbol}
                    </span>
                  </DialogDescription>

                </DialogHeader>
                {selectedSymbol && (
                  <div className="flex flex-col items-center gap-4 mt-4">
                    <div className="wallet-qr-frame">
                      <QRCode value={addresses[selectedSymbol]} size={185} />
                    </div>
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700"
                      title="Copy address"
                      onClick={() => {
                        navigator.clipboard.writeText(addresses[selectedSymbol]);
                      }}
                    >
                      <Copy size={32} />
                    </button>
                    <div className="wallet-receive-address text-xs font-mono break-all">{addresses[selectedSymbol]}</div>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          </CardContent>
        </Card>
      )}

      {listAccounts && (
        <Card className="wallet-workspace bg-gold-cardside w-full sm:p-0 border border-gray-800 backdrop-blur-md rounded-none">
          <CardContent className="wallet-accounts card min-h-[700px] p-0 space-y-5">
            <div className="wallet-page-header flex justify-between items-center p-4">
              {/* Far left aligned */}
              <div className="flex-1 flex justify-start items-center">
                <span className="font-semibold text-2xl">Accounts</span>
              </div>
              {/* Middle aligned */}
              <div className="flex-1 flex justify-center items-center">
                {/* Place your middle content here, e.g. a title */}

              </div>
              {/* Right aligned */}
              <div className="flex-1 flex justify-end items-center">
                <X size={22} onClick={() => { setListAccounts(false); setMode("dashboard") }} className="text-gray-600 cursor-pointer" />

              </div>
            </div>
            <div className="space-y-6 p-4 mt-4">
              <div className="relative">
                <Search
                  size={16}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500"
                />
                <Input
                  value={accountSearch}
                  onChange={event => setAccountSearch(event.target.value)}
                  placeholder="Search accounts"
                  className="pl-9 border-gray-700"
                  autoComplete="off"
                />
              </div>
              <ul className="space-y-2">
                {accounts
                  .filter(acc => acc.toLowerCase().includes(accountSearch.trim().toLowerCase()))
                  .map((acc) => {
                    const idx = accounts.indexOf(acc);
                    return (
                  <li
                    key={acc}
                    className={`flex items-center justify-between bg-gray-100 dark:bg-gray-800 rounded px-3 py-2 cursor-pointer ${acc === accountId ? "font-bold" : ""}`}
                    onClick={async () => {
                      if (acc !== accountId) {
                        setSwitchingAccount(true);
                        walletSessionVersionRef.current += 1;
                        const sessionVersion = walletSessionVersionRef.current;
                        setAccountId(acc);
                        accountIdRef.current = acc;
                        setCurrentAccIndex(idx);
                        setLastOpenedAccountId(acc);
                        localStorage.setItem("lastOpenedAccountId", acc);
                        localStorage.setItem("lastOpenedAccountIndex", idx.toString());
                        setListAccounts(false);
                        setError(null);
                        const cachedAddresses = addressCacheRef.current.get(acc);
                        const cachedBalances = readCachedBalances(acc);
                        if (cachedAddresses) {
                          setAddresses(cachedAddresses);
                          if (cachedAddresses.QRL) {
                            setQrlStatus(null);
                          }
                        } else {
                          setAddresses(null);
                        }
                        setBalances(cachedBalances);
                        if (
                          cachedAddresses &&
                          validatedAccountsRef.current.has(acc)
                        ) {
                          setUnlocked(true);
                          setLoading(false);
                          void fetchBalances(cachedAddresses, acc);
                          window.setTimeout(() => setSwitchingAccount(false), 120);
                          return;
                        }
                        setLoading(true);
                        try {
                          setUnlocked(false);
                          setRevealedMnemonic(null);
                          setRevealedQrlMnemonic(null);
                          setMnemonic("");
                          const wallet = await SecureWallet.loadWallet(
                            acc,
                            masterPassword,
                          );
                          if (sessionVersion !== walletSessionVersionRef.current) return;
                          if (!wallet) {
                            setError("Invalid password or wallet not found.");
                            setAddresses(null);
                            setBalances(null);
                            setMnemonic("");
                          } else {
                            const addrMap = await deriveAddresses(
                              wallet.mnemonic,
                              wallet.networks?.QRL?.address || "",
                              acc,
                            );
                            if (sessionVersion !== walletSessionVersionRef.current) return;
                            setUnlocked(true);
                            setBalances(readCachedBalances(acc));
                            if (wallet.networks?.QRL) {
                              setQrlStatus(null);
                            }
                            void fetchBalances(addrMap, acc);
                            if (!wallet.networks?.QRL) {
                              initializeQrlInBackground(
                                acc,
                                masterPassword,
                                sessionVersion,
                              );
                            }
                          }
                        } catch (e) {
                          setError("Failed to load account.");
                          setAddresses(null);
                          setBalances(null);
                          setMnemonic("");
                        } finally {
                          setLoading(false);
                          setSwitchingAccount(false);
                        }
                      }
                    }}
                  >
                    <span className="font-mono text-sm">
                      {acc === undefined
                        ? "Default"
                        : acc.charAt(0).toUpperCase() + acc.slice(1)}
                    </span>
                    <div className="flex items-center gap-2">
                      {accounts.length > 1 && (
                        <Settings size={16}
                          onClick={e => {
                            e.stopPropagation();
                            setAccountId(acc);
                            setShowSettings(true);
                            setListAccounts(false);
                          }}
                        />
                      )}
                    </div>
                  </li>
                    );
                  })}
                {accounts.length > 0 &&
                  !accounts.some(acc =>
                    acc.toLowerCase().includes(accountSearch.trim().toLowerCase()),
                  ) && (
                    <li className="py-8 text-center text-sm text-gray-500">
                      No accounts match "{accountSearch.trim()}".
                    </li>
                  )}
              </ul>
              <div className="flex flex-col justify-center items-center gap-2 mt-4">
                <Button
                  onClick={() => { setMode("create"); setListAccounts(false); }}
                  className="w-full md:w-auto flex items-center justify-center gap-2"
                >
                  <Plus size={16} /> Create New Wallet
                </Button>
                <Button
                  onClick={() => { setMode("import"); setListAccounts(false); }}
                  className="w-full md:w-auto flex items-center justify-center gap-2"
                >
                  <LogOut size={16} /> Import Existing Wallet
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {showConnectionPanel && connectionRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-60">
          <div className="max-h-[90vh] w-11/12 max-w-md overflow-y-auto rounded-2xl bg-white p-6 shadow-lg dark:bg-gray-900">
            <RequestIdentity
              name={connectionRequest.appName}
              origin={connectionRequest.event.origin || connectionRequest.appUrl}
              iconUrl={connectionRequest.appIcon}
              action="connect to your wallet"
            />
            <p className="mt-4 text-center text-sm text-gray-600 dark:text-gray-300">
              Only your selected public address will be shared. The application cannot access your private keys.
            </p>
            <div className="my-5 rounded-xl border border-gray-200 p-3 text-sm dark:border-gray-700">
              {connectionRequest.appUrl && connectionRequest.appUrl !== connectionRequest.event.origin && (
                <div className="mb-1 break-all">
                  <span className="font-semibold">Website: </span>
                  {connectionRequest.appUrl}
                </div>
              )}
              <div>
                <span className="font-semibold">Network: </span>
                {connectionRequest.network}
              </div>
              {connectionRequest.description && (
                <div className="mt-2 text-gray-600 dark:text-gray-300">
                  {connectionRequest.description}
                </div>
              )}
            </div>
            <div className="mb-4">
              <div className="font-semibold mb-1">Select Account</div>
              <Select
                value={connectionAccountId}
                onValueChange={setConnectionAccountId}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select an account" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map(acc => (
                    <SelectItem key={acc} value={acc}>
                      {acc.charAt(0).toUpperCase() + acc.slice(1)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3 mt-4">
              <Button
                variant="outline"
                onClick={() => {
                  (window as any).__NOPEWALLET_CANCEL_CONNECTION__?.();
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={() => {
                  const idx = accounts.findIndex(acc => acc === connectionAccountId);
                  if (idx >= 0) (window as any).__NOPEWALLET_CONFIRM_CONNECTION__?.(idx);
                }}
                disabled={!connectionAccountId}
              >
                Connect
              </Button>
            </div>
          </div>
        </div>
      )}

      {switchingAccount && (
        <div
          className="wallet-switching-indicator"
          role="status"
          aria-live="polite"
          aria-label="Switching wallet"
        >
          <div className="wallet-switching-card">
            <Loader2 size={22} className="animate-spin" aria-hidden="true" />
            <span>Switching wallet...</span>
          </div>
        </div>
      )}

      {mode === "dashboard" && addresses && !showSettings && !showAccount && !listAccounts && !showSignPanel && !showConnectionPanel && !connectionRequest && (
        <Card className="wallet-workspace wallet-dashboard bg-gold-cardside w-full p-0 border border-gray-800 backdrop-blur-md rounded-none">
          {showSendModal && (
            <SendCrypto
              accountId={accountId || ""}
              chain={selectedSymbol}
              fromAddress={addresses[selectedSymbol]}
              balance={selectedBalance || 0}
              token={selectedToken}
              onSuccess={(txid) => {
                console.log("TX success:", txid);
                fetchBalances(addresses);
              }}
              onClose={() => setShowSendModal(false)}
            />
          )}
          <CardContent className="card space-y-5 p-0">
            {qrlStatus && (
              <div className="mx-4 mt-4 flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                <span className="flex items-center gap-2">
                  {qrlStatus === "Preparing QRL wallet..." && (
                    <Loader2 size={14} className="animate-spin" />
                  )}
                  {qrlStatus}
                </span>
                {qrlStatus !== "Preparing QRL wallet..." && accountId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => initializeQrlInBackground(
                      accountId,
                      masterPassword,
                      walletSessionVersionRef.current,
                    )}
                  >
                    Retry
                  </Button>
                )}
              </div>
            )}
            <div className="wallet-topbar flex justify-between items-center mb-2">
              {/* Far left aligned */}
              <div className="flex-1 flex justify-start items-center hidden md:block">
                <TickerSafeLogo showText={false} colorClass='text-zinc-600 dark:text-gray-400' />
              </div>
              {/* Middle aligned */}
              <div className="flex-1 flex justify-center items-center">
                {/* Place your middle content here, e.g. a title */}
                <div className="relative w-full p-4">
                  <Button
                    variant="outline"
                    onClick={() => {
                      setAccountSearch("");
                      setListAccounts(true);
                    }}
                    className="w-full h-full min-h-[30px] text-sm md:text-lg font-semibold border border-black dark:border-gray-600 rounded pr-8 flex justify-between items-center"
                  >
                    {accountId
                      ? (accountId.charAt(0).toUpperCase() + accountId.slice(1))
                      : "Default"}
                    <span className="ml-2">&#9662;</span>
                  </Button>
                </div>
              </div>
              {/* Far right aligned */}
              <div className="flex-1 flex justify-end items-center mr-2">
                {/* Token quick-send button */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="mr-2">
                      <ScanLine size={32} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>Scan and Send</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {Object.entries(balances ?? {})
                      .filter(([symbol, data]) => (data.balance ?? 0) > 0 || (symbol === "TRX" && data.trc20_tokens && Number(data.trc20_tokens) > 0))
                      .map(([symbol, data]) => (
                        <DropdownMenuItem
                          key={symbol}
                          onSelect={() => {
                            setSelectedSymbol(symbol);
                            setSelectedToken(null);
                            setShowAccount(false);
                            setSelectedBalance(data.balance ?? null);
                            setSelectedUSD(data.usd ?? null);
                            setShowSendModal(true);
                          }}
                        >
                          <span className="flex items-center gap-2">
                            <img
                              src={networkIcon(symbol)}
                              alt={symbol}
                              className="w-4 h-4"
                            />
                            <span>{symbol}</span>
                            <span className="ml-2 text-xs text-gray-500">
                              {symbol === "TRX" && data.trc20_tokens && Number(data.trc20_tokens) > 0
                                ? `${Number(data.trc20_tokens).toFixed(2)} USDT`
                                : data.balance?.toFixed(4)}
                            </span>
                          </span>
                        </DropdownMenuItem>
                      ))}
                    {Object.entries(balances ?? {}).flatMap(([network, data]) =>
                      (data.tokens ?? [])
                        .map(token => withKnownTokenMetadata(network, token))
                        .filter(token =>
                          token.balance > 0 &&
                          token.contract_address &&
                          token.decimals !== undefined &&
                          !(network === "TRX" &&
                            token.symbol.toUpperCase() === "USDT" &&
                            data.trc20_tokens)
                        )
                        .map(token => (
                          <DropdownMenuItem
                            key={`quick-${network}-${token.symbol}-${token.contract_address}`}
                            onSelect={() => {
                              setSelectedSymbol(network);
                              setSelectedToken({
                                symbol: token.symbol,
                                balance: token.balance,
                                usd: token.usd,
                                contractAddress: token.contract_address!,
                                decimals: token.decimals!,
                              });
                              setSelectedBalance(token.balance);
                              setSelectedUSD(token.usd ?? null);
                              setShowAccount(false);
                              setShowSendModal(true);
                            }}
                          >
                            <span className="flex items-center gap-2 w-full">
                              {token.symbol.toUpperCase() === "USDT" ? (
                                <img src="/cryptos/tether-usdt-logo.svg" alt="USDT" className="w-4 h-4" />
                              ) : (
                                <span className="wallet-token-icon wallet-token-icon-small" aria-hidden="true">
                                  {token.symbol.slice(0, 1).toUpperCase()}
                                </span>
                              )}
                              <span>{token.symbol}</span>
                              <img
                                src={NETWORK_ICONS[network]}
                                alt={network}
                                title={network}
                                className="h-3.5 w-3.5"
                              />
                              <span className="ml-auto text-xs text-gray-500">
                                {token.balance.toLocaleString(undefined, { maximumFractionDigits: 4 })}
                              </span>
                            </span>
                          </DropdownMenuItem>
                        ))
                    )}
                    {/* Special case for USDT (TRC20) */}
                    {balances?.TRX && balances.TRX.trc20_tokens && Number(balances.TRX.trc20_tokens) > 0 && (
                      <DropdownMenuItem
                        key="USDT_TRC20"
                        onSelect={() => {
                          openTokenAsset("TRX", {
                            symbol: "USDT",
                            balance: Number(balances.TRX.trc20_tokens),
                            usd: Number(balances.TRX.trc20_tokens),
                            decimals: TRON_USDT_DECIMALS,
                            contractAddress: TRON_USDT_CONTRACT,
                          });
                        }}
                      >
                        <span className="flex items-center gap-2">
                          <img src="/cryptos/tether-usdt-logo.svg" alt="USDT" className="w-4 h-4" />
                          <span>USDT (TRC20)</span>
                          <span className="ml-2 text-xs text-gray-500">
                            {Number(balances.TRX.trc20_tokens).toFixed(2)}
                          </span>
                        </span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Settings size={22} onClick={() => setShowSettings(true)} className="mr-2 text-gray-600 cursor-pointer" />
                <DarkModeToggle />
                <Lock size={22} onClick={logout} className="text-gray-600 cursor-pointer" />
              </div>
            </div>
            {/* Total USD balance */}
            <div className="wallet-balance-card flex justify-between items-center mb-4 px-2">
              <div>
                <span className="wallet-eyebrow">Total portfolio value</span>
                <span className="wallet-total-balance block">
                  $
                  {balances ? Object.values(balances)
                    .reduce((sum, data) => {
                      const usd = data.usd ?? 0;
                      const tokenUsd = data.tokens_usd ?? (
                        data.trc20_tokens ? Number(data.trc20_tokens) : 0
                      );
                      return sum + usd + tokenUsd;
                    }, 0)
                    .toFixed(2) : "—"}
                </span>
                <span className="wallet-balance-caption">Across all supported networks</span>
              </div>
              <Button
                variant="ghost"
                onClick={() => fetchBalances(addresses)}
                className="wallet-refresh-button text-gray-600 hover:"
              >
                <RefreshCw
                  size={16}
                  className={refreshing ? "animate-spin" : ""}
                />
              </Button>
            </div>
            {!balances && (
              <div className="wallet-balance-loading" aria-label="Wallet addresses">
                {Object.entries(addresses as Record<string, string>).map(([symbol, address]) => (
                  <div
                    key={symbol}
                    className="wallet-asset-row bg-gold-cardback p-3 border border-gray-700"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center min-w-0">
                        <img
                          src={NETWORK_ICONS[symbol]}
                          alt={symbol}
                          className="w-7 h-7 mr-3 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="font-semibold">{symbol}</span>
                          <p className="mt-1 flex items-center text-xs text-gray-500">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="mr-1 h-4 w-4 p-0"
                              title={`Copy ${symbol} address`}
                              onClick={() => navigator.clipboard.writeText(address)}
                            >
                              <Copy size={14} />
                            </Button>
                            <span className="truncate font-mono">
                              {address.slice(0, 8)}...{address.slice(-8)}
                            </span>
                          </p>
                        </div>
                      </div>
                      {refreshing && (
                        <span
                          className="flex items-center text-gray-500"
                          aria-label="Balance pending"
                        >
                          <Loader2 size={16} className="animate-spin" />
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {!balances && !refreshing && (
              <div className="wallet-balance-empty">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fetchBalances(addresses)}
                >
                  Refresh balances
                </Button>
              </div>
            )}
            {Object.entries(balances ?? {})
              .sort(([, a], [, b]) => (b.usd ?? 0) - (a.usd ?? 0))
              .flatMap(([symbol, data]) => {
                // For TRX, also show USDT (TRC20) as a separate row if present
                if (symbol === "TRX" && data.trc20_tokens) {
                  return [
                    // TRX row
                    (
                      <div
                        key={symbol}
                        onClick={() => openNetworkAsset(symbol, data.balance ?? 0, data.usd)}
                        className="wallet-asset-row bg-gold-cardback p-3 border border-gray-700"
                      >
                        <div className="flex justify-between items-center">
                          <div>
                            <img
                              src="/cryptos/tron.svg"
                              alt="TRX"
                              title="TRX"
                              className="w-5 h-5 mr-2 inline-block align-middle"
                            />
                            <span className="align-middle font-semibold">TRX</span>
                            <p className="text-sm text-gray-400">
                              {data.price && (
                                <span className="text-[12px] text-gray-400">
                                  @ ${data.price.toFixed(2)}
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <p className="text-lg font-semibold ">
                              {data.balance?.toFixed(6)}
                            </p>
                            <p className="text-[12px] text-gray-400">
                              {data.usd && (
                                <span>
                                  ≈ ${data.usd.toFixed(2)} USD
                                </span>
                              )}
                            </p>
                          </div>
                        </div>
                        <p className="text-xs text-gray-500 break-all mt-2">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="p-1 text-gray-500 hover:text-gray-700 h-4 w-4 mr-2"
                            title="Copy address"
                            onClick={e => {
                              e.stopPropagation();
                              navigator.clipboard.writeText(addresses[symbol]);
                            }}
                          >
                            <Copy size={16} />
                          </Button>
                          <span className="font-mono">
                            {addresses[symbol]
                              ? `${addresses[symbol].slice(0, 6)}...${addresses[symbol].slice(-6)}`
                              : ""}
                          </span>
                        </p>
                      </div>
                    ),
                    // USDT (TRC20) row
                    (
                      <div
                        key="USDT_TRC20"
                        onClick={() => openTokenAsset(symbol, {
                          symbol: "USDT",
                          balance: Number(data.trc20_tokens),
                          usd: Number(data.trc20_tokens),
                          decimals: TRON_USDT_DECIMALS,
                          contractAddress: TRON_USDT_CONTRACT,
                        })}
                        className="wallet-asset-row bg-gold-cardback p-3 border border-gray-700"
                      >
                        <div className="flex justify-between items-center">
                          <div>
                            <img
                              src="/cryptos/tether-usdt-logo.svg"
                              alt="USDT"
                              title="USDT (TRC20)"
                              className="w-5 h-5 mr-2 inline-block align-middle"
                            />
                            <span className="align-middle font-semibold">
                              USDT <sup className="text-[8px] text-gray-400 align-super">
                                <img src="/cryptos/tron.svg" alt="TRC20" className="inline-block w-3 h-3" />
                              </sup>
                            </span>
                            <p className="text-sm text-gray-400">
                              <img
                                src={NETWORK_ICONS.TRX}
                                alt="TRX"
                                title="Tron"
                                className="inline-block h-4 w-4 mr-2"
                              />
                              <span className="text-[12px] text-gray-400">@ $1.00</span>
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <p className="text-lg font-semibold ">
                              {Number(data.trc20_tokens).toFixed(2)}
                            </p>
                            <p className="text-[12px] text-gray-400">
                              <span>
                                ≈ ${Number(data.trc20_tokens).toFixed(2)} USD
                              </span>
                            </p>
                          </div>
                        </div>
                        <p className="text-xs text-gray-500 break-all mt-2">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="p-1 text-gray-500 hover:text-gray-700 h-4 w-4 mr-2"
                            title="Copy address"
                            onClick={e => {
                              e.stopPropagation();
                              navigator.clipboard.writeText(addresses[symbol]);
                            }}
                          >
                            <Copy size={16} />
                          </Button>
                          <span className="font-mono">
                            {addresses[symbol]
                              ? `${addresses[symbol].slice(0, 6)}...${addresses[symbol].slice(-6)}`
                              : ""}
                          </span>
                        </p>
                      </div>
                    ),
                    ...(data.tokens ?? [])
                      .map(token => withKnownTokenMetadata(symbol, token))
                      .filter(token =>
                        token.balance > 0 &&
                        token.symbol.toUpperCase() !== "USDT"
                      )
                      .map(token => renderTokenAssetRow(symbol, token)),
                  ];
                }
                // Default row for all other tokens
                return [
                  (
                  <div
                    key={symbol}
                    onClick={() => openNetworkAsset(symbol, data.balance ?? 0, data.usd)}
                    className="wallet-asset-row bg-gold-cardback p-3 border border-gray-700"
                  >
                    <div className="flex justify-between items-center cursor-pointer">
                      <div>
                        <img
                          src={networkIcon(symbol)}
                          alt={symbol}
                          title={symbol}
                          className="w-5 h-5 mr-2 inline-block align-middle"
                        />
                        <span className="align-middle font-semibold text-lg">{symbol}</span>
                        <p className="text-sm text-gray-400">
                          {data.price && (
                            <span className="text-[12px] text-gray-400">
                              @ ${data.price.toFixed(2)}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <p className="text-lg font-semibold ">
                          {data.balance?.toFixed(6)}
                        </p>
                        <p className="text-[12px] text-gray-400">
                          {data.usd && (
                            <span>
                              ≈ ${data.usd.toFixed(2)} USD
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <p className="text-xs text-gray-500 break-all mt-2">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="p-1 text-gray-500 hover:text-gray-700 h-4 w-4 mr-2"
                        title="Copy address"
                        onClick={e => {
                          e.stopPropagation();
                          navigator.clipboard.writeText(addresses[symbol]);
                        }}
                      >
                        <Copy size={16} />
                      </Button>
                      <span className="font-mono">
                        {addresses[symbol]
                          ? `${addresses[symbol].slice(0, 6)}...${addresses[symbol].slice(-6)}`
                          : ""}
                      </span>
                    </p>
                  </div>
                  ),
                  ...(data.tokens ?? [])
                    .filter(token => token.balance > 0)
                    .map(token => renderTokenAssetRow(symbol, token)),
                ];
              })}
            <div className="h-16" aria-hidden="true" />
            <div className="wallet-offers"></div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}