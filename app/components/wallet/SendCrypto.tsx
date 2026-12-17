"use client";

import React, { useRef, useState } from "react";
import * as bip39 from "bip39";
import * as bip32Factory from "bip32";
import hdkey from "hdkey";
import * as ecc from '@bitcoinerlab/secp256k1';
import { ethers } from "ethers";
import { Keypair, Connection, Transaction, SystemProgram, PublicKey } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAccount,
  getAssociatedTokenAddressSync,
  getMint,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { SecureWallet } from "./secureWallet";
import { TronWeb } from "tronweb";
import { derivePath } from "ed25519-hd-key";
import WalletQRScanner from "./QRScanner";
import {
  deriveAlgorandAccount,
  isValidAlgorandAddress,
  signAlgorandPayment,
} from "@/lib/algorand";
import {
  isValidQrlAddress,
  qrlAmountToShor,
  signQrlTransaction,
} from "@/lib/qrlWallet";
import {
  explorerAddress,
  networkIcon,
  networkName,
} from "@/lib/networks";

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
  QrCodeIcon
} from "lucide-react";
import { Button } from "@/components/ui/button";

const bip32 = bip32Factory.default(ecc);

async function readApiResponse(
  response: Response,
  fallback: string,
): Promise<Record<string, unknown>> {
  const contentType = response.headers.get("content-type") || "";
  const text = await response.text();
  if (contentType.includes("application/json")) {
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`${fallback}: the server returned invalid JSON`);
    }
  }
  if (text.trim().startsWith("<")) {
    throw new Error(
      `${fallback}: the network service returned an unavailable response (HTTP ${response.status})`,
    );
  }
  throw new Error(
    `${fallback}: ${text.trim().slice(0, 180) || `HTTP ${response.status}`}`,
  );
}

function sendErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : String(error || "");
  if (/unexpected token|not valid json/i.test(message)) {
    return `${fallback}. The network service returned an invalid response; try again.`;
  }
  if (/403|access denied|forbidden/i.test(message)) {
    return `${fallback}. The network provider refused the request; try again.`;
  }
  if (/failed to fetch|networkerror|ECONN|ETIMEDOUT|timeout/i.test(message)) {
    return `${fallback}. The network service is temporarily unavailable; try again.`;
  }
  return message || fallback;
}

export type WalletToken = {
  symbol: string;
  balance: number;
  decimals: number;
  contractAddress: string;
  usd?: number;
};

interface Props {
  accountId: string;
  chain: string;
  fromAddress: string;
  balance: number;
  token?: WalletToken | null;
  onSuccess?: (txid: string) => void;
  onClose?: () => void;
}

export default function SendCrypto({
  accountId,
  chain,
  fromAddress,
  balance,
  token = null,
  onSuccess,
  onClose,
}: Props) {
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [txid, setTxid] = useState<string | null>(null);
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const [mnemonic, setMnemonic] = useState(""); // Assume we get this securely
  const [showPasswordPrompt, setShowPasswordPrompt] = useState(false);
  const [masterPassword, setMasterPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [successTransfer, setSuccessTransfer] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const sendInProgressRef = useRef(false);
  const unlockInProgressRef = useRef(false);
  const assetSymbol = token?.symbol || chain;
  const closeSend = () => {
    setMnemonic("");
    setMasterPassword("");
    setPasswordError(null);
    onClose?.();
  };
  // ----------------------------------------
  // PRIVATE KEY DERIVATION (ALL CHAINS)
  // ----------------------------------------


  async function getMnemonic(masterPassword: string) {
    const decrypted = await SecureWallet.loadMnemonic(accountId, masterPassword);
    setMnemonic(decrypted || "");
    return decrypted;
  }

  async function derivePrivateKey() {
    const seed = await bip39.mnemonicToSeed(mnemonic);
    

    if (["ETH", "BNB", "AVAX", "BASE", "POL"].includes(chain)) {
      const wallet = ethers.Wallet.fromMnemonic(mnemonic, "m/44'/60'/0'/0/0");
      return wallet.privateKey;
    }

    if (chain === "SOL") {
      const path = "m/44'/501'/0'";
      const derived = derivePath(path, seed.toString("hex")).key;
      const kp = Keypair.fromSeed(derived);
      return kp;
    }

    if (chain === "TRX") {
      const root = bip32.fromSeed(seed);
      const child = root.derivePath("m/44'/195'/0'/0/0");
      const privateKey = Buffer.from(child.privateKey!).toString("hex");
      return privateKey;
    }

    if (chain === "ALGO") {
      return deriveAlgorandAccount(seed.toString("hex"));
    }

    throw new Error("Unsupported chain in derivation: " + chain);
  }

  // ----------------------------------------
  // SEND EVM
  // ----------------------------------------
  async function sendEvm(privateKey: string) {
    const rpcUrls: Record<string, string> = {
      ETH:
        process.env.NEXT_PUBLIC_ETH_RPC_URL ||
        "https://ethereum-rpc.publicnode.com",
      BNB: "https://bsc-rpc.publicnode.com",
      AVAX: "https://avalanche-c-chain-rpc.publicnode.com",
      BASE: "https://base-rpc.publicnode.com",
      POL: "https://polygon-bor-rpc.publicnode.com",
    };
    const chainIds: Record<string, number> = {
      ETH: 1,
      BNB: 56,
      AVAX: 43114,
      BASE: 8453,
      POL: 137,
    };
    const rpc = rpcUrls[chain];
    const expectedChainId = chainIds[chain];
    if (!rpc || !expectedChainId) throw new Error("Invalid EVM chain");
    if (!ethers.utils.isAddress(recipient)) {
      throw new Error("Invalid recipient address");
    }

    const provider = new ethers.providers.JsonRpcProvider(rpc, {
      chainId: expectedChainId,
      name: chain,
    });
    const signer = new ethers.Wallet(privateKey, provider);
    if (signer.address.toLowerCase() !== fromAddress.toLowerCase()) {
      throw new Error("The unlocked wallet does not match the sending address");
    }
    const { chainId } = await provider.getNetwork();
    if (chainId !== expectedChainId) {
      throw new Error("The RPC returned a different network");
    }
    const wantsMax = amount === "max" || amount === balance.toString();
    let transactionRequest: ethers.providers.TransactionRequest;
    const gasPrice = await provider.getGasPrice();
    let gasLimit: ethers.BigNumber;

    if (token) {
      if (!ethers.utils.isAddress(token.contractAddress)) {
        throw new Error("Invalid token contract address");
      }
      const erc20 = new ethers.Contract(
        token.contractAddress,
        [
          "function decimals() view returns (uint8)",
          "function balanceOf(address) view returns (uint256)",
          "function transfer(address,uint256) returns (bool)",
        ],
        signer,
      );
      const [onChainDecimals, tokenBalance] = await Promise.all([
        erc20.decimals() as Promise<number>,
        erc20.balanceOf(fromAddress) as Promise<ethers.BigNumber>,
      ]);
      if (onChainDecimals !== token.decimals) {
        throw new Error("Token metadata does not match the contract");
      }
      let tokenUnits: ethers.BigNumber;
      try {
        tokenUnits = wantsMax
          ? tokenBalance
          : ethers.utils.parseUnits(amount, token.decimals);
      } catch {
        throw new Error(`Invalid ${token.symbol} amount`);
      }
      if (tokenUnits.lte(0)) throw new Error("Amount must be greater than zero");
      if (tokenBalance.lt(tokenUnits)) {
        throw new Error(`Insufficient ${token.symbol} balance`);
      }
      transactionRequest = await erc20.populateTransaction.transfer(
        recipient,
        tokenUnits,
      );
      gasLimit = await provider.estimateGas({
        ...transactionRequest,
        from: fromAddress,
      });
      const nativeBalance = await provider.getBalance(fromAddress);
      if (nativeBalance.lt(gasPrice.mul(gasLimit))) {
        throw new Error(`Insufficient ${chain} balance for the token transfer fee`);
      }
    } else {
      const walletBalance = await provider.getBalance(fromAddress);
      gasLimit = await provider.estimateGas({
        to: recipient,
        from: fromAddress,
        value: 0,
      });
      const gasFee = gasPrice.mul(gasLimit);
      let valueToSend: ethers.BigNumber;
      if (wantsMax) {
        if (walletBalance.lte(gasFee)) {
          throw new Error("Insufficient balance for gas fee");
        }
        valueToSend = walletBalance.sub(gasFee);
      } else {
        try {
          valueToSend = ethers.utils.parseEther(amount);
        } catch {
          throw new Error(`Invalid ${chain} amount`);
        }
        if (valueToSend.lte(0)) throw new Error("Amount must be greater than zero");
        if (walletBalance.lt(valueToSend.add(gasFee))) {
          throw new Error("Insufficient balance for the transfer and gas fee");
        }
      }
      transactionRequest = { to: recipient, value: valueToSend };
    }

    const populated = await signer.populateTransaction({
      ...transactionRequest,
      chainId: expectedChainId,
      gasPrice,
      gasLimit,
    });
    const signedTransaction = await signer.signTransaction(populated);
    const res = await fetch("/api/evm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chain, signedTransaction }),
    });
    const data = await readApiResponse(res, "EVM transaction failed");
    if (!res.ok) throw new Error(
      typeof data.error === "string" ? data.error : "EVM transaction failed",
    );

    if (typeof data.hash !== "string") {
      throw new Error("EVM transaction failed: the server did not return a transaction hash");
    }
    return data.hash;
  }

  // ----------------------------------------
  // SEND SOLANA
  // ----------------------------------------
  async function sendSolana(keypair: Keypair) {
    if (keypair.publicKey.toBase58() !== fromAddress) {
      throw new Error("The unlocked wallet does not match the sending address");
    }
    const connection = new Connection(
      process.env.NEXT_PUBLIC_SOLANA_RPC_URL ||
        "https://solana-rpc.publicnode.com",
      "confirmed",
    );
    let recipientPubkey: PublicKey;
    try {
      recipientPubkey = new PublicKey(recipient);
    } catch {
      throw new Error("Invalid Solana recipient address");
    }
    const latest = await connection.getLatestBlockhash("confirmed");
    const transaction = new Transaction({
      feePayer: keypair.publicKey,
      recentBlockhash: latest.blockhash,
    });

    if (token) {
      let mint: PublicKey;
      try {
        mint = new PublicKey(token.contractAddress);
      } catch {
        throw new Error("Invalid Solana token mint address");
      }
      const mintAccount = await connection.getAccountInfo(mint, "confirmed");
      if (!mintAccount) throw new Error("Solana token mint was not found");
      const tokenProgramId = mintAccount.owner.equals(TOKEN_2022_PROGRAM_ID)
        ? TOKEN_2022_PROGRAM_ID
        : mintAccount.owner.equals(TOKEN_PROGRAM_ID)
          ? TOKEN_PROGRAM_ID
          : null;
      if (!tokenProgramId) {
        throw new Error("Unsupported Solana token program");
      }
      const mintInfo = await getMint(
        connection,
        mint,
        "confirmed",
        tokenProgramId,
      );
      if (mintInfo.decimals !== token.decimals) {
        throw new Error("Token metadata does not match the mint");
      }
      const source = getAssociatedTokenAddressSync(
        mint,
        keypair.publicKey,
        false,
        tokenProgramId,
      );
      const destination = getAssociatedTokenAddressSync(
        mint,
        recipientPubkey,
        false,
        tokenProgramId,
      );
      const sourceAccount = await getAccount(
        connection,
        source,
        "confirmed",
        tokenProgramId,
      );
      const destinationAccount = await connection.getAccountInfo(destination);
      const senderBalance = await connection.getBalance(keypair.publicKey, "confirmed");
      const estimatedFee = (
        await connection.getFeeForMessage(
          new Transaction({
            feePayer: keypair.publicKey,
            recentBlockhash: latest.blockhash,
          })
            .add(createTransferCheckedInstruction(
              source,
              mint,
              destination,
              keypair.publicKey,
              1,
              token.decimals,
              [],
              tokenProgramId,
            ))
            .compileMessage(),
          "confirmed",
        )
      ).value ?? 5_000;
      const destinationRent = destinationAccount
        ? 0
        : await connection.getMinimumBalanceForRentExemption(165);
      if (!destinationAccount) {
        transaction.add(
          createAssociatedTokenAccountInstruction(
            keypair.publicKey,
            destination,
            recipientPubkey,
            mint,
            tokenProgramId,
          ),
        );
      }
      if (senderBalance < estimatedFee + destinationRent) {
        throw new Error(
          `Insufficient SOL for token transfer fees and recipient account creation. At least ${((estimatedFee + destinationRent) / 1e9).toFixed(6)} SOL is required.`,
        );
      }

      let tokenUnits: bigint;
      if (amount === "max" || amount === balance.toString()) {
        tokenUnits = sourceAccount.amount;
      } else {
        if (!/^\d+(?:\.\d+)?$/.test(amount)) {
          throw new Error(`Invalid ${token.symbol} amount`);
        }
        const [whole, fraction = ""] = amount.split(".");
        if (fraction.length > token.decimals) {
          throw new Error(`Too many decimal places for ${token.symbol}`);
        }
        const decimalScale = BigInt(`1${"0".repeat(token.decimals)}`);
        tokenUnits =
          BigInt(whole || "0") * decimalScale +
          BigInt(fraction.padEnd(token.decimals, "0") || "0");
      }
      if (tokenUnits <= BigInt(0)) throw new Error("Amount must be greater than zero");
      if (tokenUnits > sourceAccount.amount) {
        throw new Error(`Insufficient ${token.symbol} balance`);
      }
      transaction.add(
        createTransferCheckedInstruction(
          source,
          mint,
          destination,
          keypair.publicKey,
          tokenUnits,
          token.decimals,
          [],
          tokenProgramId,
        ),
      );
    } else {
      const parsedAmount = Number(amount);
      const wantsMax = amount === "max" || amount === balance.toString();
      if (!wantsMax && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
        throw new Error("Amount must be greater than zero");
      }
      let lamports = Math.round(parsedAmount * 1e9);
      const feeTransaction = new Transaction({
        feePayer: keypair.publicKey,
        recentBlockhash: latest.blockhash,
      }).add(
        SystemProgram.transfer({
          fromPubkey: keypair.publicKey,
          toPubkey: recipientPubkey,
          lamports: 0,
        }),
      );
      const fee =
        (await connection.getFeeForMessage(
          feeTransaction.compileMessage(),
          "confirmed",
        )).value ?? 5000;
      const senderBalance = await connection.getBalance(keypair.publicKey);
      const senderRent = senderBalance > 0
        ? await connection.getMinimumBalanceForRentExemption(0)
        : 0;
      if (wantsMax) lamports = senderBalance - fee - senderRent;
      if (lamports <= 0 || senderBalance < lamports + fee + senderRent) {
        throw new Error(
          `Insufficient SOL for the transfer, network fee, and rent reserve. Keep at least ${((fee + senderRent) / 1e9).toFixed(6)} SOL in the sender account.`,
        );
      }
      transaction.add(
        SystemProgram.transfer({
          fromPubkey: keypair.publicKey,
          toPubkey: recipientPubkey,
          lamports,
        }),
      );
    }

    transaction.sign(keypair);
    const serializedTransaction = transaction
      .serialize({ requireAllSignatures: true })
      .toString("base64");
    const res = await fetch("/api/solana", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        serializedTransaction,
        blockhash: latest.blockhash,
        lastValidBlockHeight: latest.lastValidBlockHeight,
      }),
    });
    const data = await readApiResponse(res, "Solana transaction failed");
    if (!res.ok) {
      throw new Error(
        typeof data.error === "string" ? data.error : "Solana send failed",
      );
    }
    if (typeof data.txid !== "string") {
      throw new Error("Solana transaction failed: the server did not return a transaction ID");
    }
    if (data.status === "submitted" && typeof data.warning === "string") {
      setSendNotice(data.warning);
    }
    return data.txid;
  }

  // ----------------------------------------
  // SEND TRON
  // ----------------------------------------
  async function sendTron(privateKey: string) {
    const tronWeb = new TronWeb({
      fullHost: "https://api.trongrid.io",
      privateKey,
    });

    if (token) {
      if (amount === "max") {
        throw new Error("Choose an exact amount before sending this token");
      }
      const contract = await tronWeb.contract().at(token.contractAddress);
      const units = ethers.utils.parseUnits(amount, token.decimals);
      const txid = await contract.transfer(recipient, units.toString()).send();
      if (!txid) throw new Error(`${token.symbol} send failed`);
      return txid as string;
    }

    const tx = await tronWeb.transactionBuilder.sendTrx(
      recipient,
      Number(amount) * 1e6,
      fromAddress
    );

    const signed = await tronWeb.trx.sign(tx);
    const broadcast = await tronWeb.trx.sendRawTransaction(signed);

    if (!broadcast.txid) throw new Error("TRX send failed");

    return broadcast.txid;
  }

  async function sendAlgorand() {
    if (!isValidAlgorandAddress(recipient)) {
      throw new Error("Invalid Algorand recipient address.");
    }
    const seed = await bip39.mnemonicToSeed(mnemonic);
    const account = deriveAlgorandAccount(seed.toString("hex"));
    try {
      if (account.address !== fromAddress) {
        throw new Error("The unlocked wallet does not match the sending address.");
      }
      const [paramsResponse, accountResponse] = await Promise.all([
        fetch("/api/algorand", { cache: "no-store" }),
        fetch(`/api/algorand?address=${encodeURIComponent(fromAddress)}`, {
          cache: "no-store",
        }),
      ]);
      const [params, accountState] = await Promise.all([
        readApiResponse(paramsResponse, "Algorand transaction parameters failed"),
        readApiResponse(accountResponse, "Algorand balance lookup failed"),
      ]);
      if (!paramsResponse.ok || !accountResponse.ok) {
        throw new Error(
          typeof params.error === "string"
            ? params.error
            : typeof accountState.error === "string"
              ? accountState.error
              : "Algorand network is unavailable.",
        );
      }
      if (
        typeof params.fee !== "number" ||
        typeof params.minFee !== "number" ||
        typeof params.firstRound !== "number" ||
        typeof params.lastRound !== "number" ||
        typeof params.genesisHash !== "string" ||
        typeof params.genesisId !== "string" ||
        typeof accountState.balanceMicroAlgos !== "number" ||
        typeof accountState.minimumBalanceMicroAlgos !== "number"
      ) {
        throw new Error("Algorand returned invalid network data.");
      }
      const fee = BigInt(Math.floor(params.fee));
      const minimumBalance = BigInt(Math.floor(accountState.minimumBalanceMicroAlgos));
      const chainBalance = BigInt(Math.floor(accountState.balanceMicroAlgos));
      const wantsMax = amount === "max" || amount === balance.toString();
      let microAlgos: bigint;
      if (wantsMax) {
        microAlgos = chainBalance - minimumBalance - fee;
      } else {
        if (!/^\d+(?:\.\d{1,6})?$/.test(amount)) {
          throw new Error("Invalid ALGO amount. Algorand supports up to 6 decimal places.");
        }
        const [whole, fraction = ""] = amount.split(".");
        microAlgos = BigInt(whole) * 1_000_000n
          + BigInt(fraction.padEnd(6, "0") || "0");
      }
      if (
        microAlgos <= 0n ||
        chainBalance < microAlgos + fee ||
        chainBalance - microAlgos - fee < minimumBalance
      ) {
        throw new Error("Insufficient ALGO for the transfer, minimum balance, and network fee.");
      }
      const signed = signAlgorandPayment({
        account,
        recipient,
        microAlgos,
        suggestedParams: {
          fee: Number(fee),
          minFee: params.minFee,
          firstRound: params.firstRound,
          lastRound: params.lastRound,
          genesisHash: params.genesisHash,
          genesisId: params.genesisId,
        },
      });
      const response = await fetch("/api/algorand", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signedTransaction: btoa(String.fromCharCode(...signed)),
        }),
      });
      const data = await readApiResponse(response, "Algorand send failed");
      if (!response.ok || typeof data.txid !== "string") {
        throw new Error(
          typeof data.error === "string" ? data.error : "Algorand send failed.",
        );
      }
      return data.txid;
    } finally {
      account.secretKey.fill(0);
      account.publicKey.fill(0);
      seed.fill(0);
    }
  }

  async function sendQrl(): Promise<string> {
    if (!isValidQrlAddress(recipient)) {
      throw new Error("Invalid QRL recipient address.");
    }
    if (!navigator.locks) {
      throw new Error("This browser cannot safely coordinate QRL one-time signatures.");
    }
    return navigator.locks.request(`nopewallet:qrl:${fromAddress}`, async () => {
      const wallet = await SecureWallet.loadWallet(accountId, masterPassword);
      const qrl = wallet?.networks?.QRL;
      if (!qrl || qrl.address !== fromAddress) {
        throw new Error("The unlocked QRL wallet does not match the sending address.");
      }
      const stateResponse = await fetch(
        `/api/qrl?address=${encodeURIComponent(fromAddress)}`,
        { cache: "no-store" },
      );
      const state = await readApiResponse(stateResponse, "QRL balance lookup failed");
      if (
        !stateResponse.ok ||
        typeof state.balanceShor !== "string" ||
        typeof state.nextOtsIndex !== "number" ||
        state.otsFound !== true ||
        typeof state.feeShor !== "string"
      ) {
        throw new Error(
          typeof state.error === "string"
            ? state.error
            : "QRL network returned invalid account state.",
        );
      }
      const balanceShor = BigInt(state.balanceShor);
      const feeShor = BigInt(state.feeShor);
      const amountShor = amount === "max" || amount === balance.toString()
        ? balanceShor - feeShor
        : qrlAmountToShor(amount);
      if (amountShor <= 0n || amountShor + feeShor > balanceShor) {
        throw new Error("Insufficient QRL for the transfer and network fee.");
      }
      const prepareResponse = await fetch("/api/qrl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "prepare",
          sender: fromAddress,
          recipient,
          amountShor: amountShor.toString(),
          feeShor: feeShor.toString(),
          publicKeyHex: qrl.publicKey,
        }),
      });
      const prepared = await readApiResponse(
        prepareResponse,
        "QRL transaction preparation failed",
      );
      if (
        !prepareResponse.ok ||
        typeof prepared.transaction !== "string" ||
        typeof prepared.hashable !== "string"
      ) {
        throw new Error(
          typeof prepared.error === "string"
            ? prepared.error
            : "QRL transaction preparation failed.",
        );
      }
      const reserved = await SecureWallet.reserveQrlOts(
        accountId,
        masterPassword,
        state.nextOtsIndex,
      );
      const reservation =
        reserved.reservations[reserved.reservations.length - 1];
      if (!reservation) throw new Error("Unable to reserve a QRL signature index.");
      const hashable = Uint8Array.from(
        atob(prepared.hashable),
        (character) => character.charCodeAt(0),
      );
      let signed: Awaited<ReturnType<typeof signQrlTransaction>>;
      try {
        signed = await signQrlTransaction({
          hexSeed: qrl.hexSeed,
          otsIndex: reservation.index,
          hashable,
        });
      } catch (error) {
        throw new Error(
          `${error instanceof Error ? error.message : "QRL signing failed."} OTS index ${reservation.index} remains reserved and will not be reused.`,
        );
      } finally {
        hashable.fill(0);
      }
      const broadcastResponse = await fetch("/api/qrl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "broadcast",
          transaction: prepared.transaction,
          signatureHex: signed.signatureHex,
          transactionHashHex: signed.transactionHashHex,
        }),
      });
      const broadcast = await readApiResponse(
        broadcastResponse,
        "QRL broadcast failed",
      );
      if (!broadcastResponse.ok || typeof broadcast.txid !== "string") {
        const error =
          typeof broadcast.error === "string"
            ? broadcast.error
            : "QRL broadcast failed.";
        throw new Error(
          `${error} OTS index ${reservation.index} remains reserved and will not be reused.`,
        );
      }
      try {
        await SecureWallet.updateQrlReservation(
          accountId,
          masterPassword,
          reservation.index,
          {
            status: "submitted",
            transactionHash: broadcast.txid,
          },
        );
      } catch (error) {
        console.warn("QRL broadcast succeeded but reservation status could not be saved.", error);
        setSendNotice(
          "The QRL transaction was submitted, but its local status record could not be updated. Do not resend it.",
        );
      }
      return broadcast.txid;
    });
  }

  // ----------------------------------------
  // MASTER SEND FUNCTION
  // ----------------------------------------
  async function handleSend() {
    if (sendInProgressRef.current) return;
    sendInProgressRef.current = true;
    try {
      setLoading(true);
      setError(null);
      setSendNotice(null);

      if (!recipient || !amount) {
        setError("Recipient and amount required.");
        return;
      }

      if (!mnemonic) {
        setError("Unlock the wallet before sending.");
        return;
      }

      let resultTxid = "";

      if (["ETH", "BNB", "AVAX", "BASE", "POL"].includes(chain)) {
        const pk = await derivePrivateKey();
        resultTxid = await sendEvm(pk as string);
      } else if (chain === "SOL") {
        const keypair = await derivePrivateKey();
        resultTxid = await sendSolana(keypair as Keypair);
      } else if (chain === "TRX") {
        const pk = await derivePrivateKey();
        resultTxid = await sendTron(pk as string);
      } else if (chain === "ALGO") {
        resultTxid = await sendAlgorand();
      } else if (chain === "QRL") {
        resultTxid = await sendQrl();
      } else {
        throw new Error("Unsupported chain for sending.");
      }

      setSuccessTransfer(true);
      setWaiting(false);
      setTxid(resultTxid);
      onSuccess?.(resultTxid);
    } catch (err: any) {
      setWaiting(false);
      setError(sendErrorMessage(err, "Send failed"));
    } finally {
      setMnemonic("");
      setMasterPassword("");
      sendInProgressRef.current = false;
      setLoading(false);
    }
  }

  async function handlePasswordSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (unlockInProgressRef.current || loading || sendInProgressRef.current) return;
    unlockInProgressRef.current = true;
    setLoading(true);
    setPasswordError(null);
    try {
      const decrypted = await SecureWallet.loadMnemonic(accountId, masterPassword);

      if (!decrypted) {
        setPasswordError("Invalid password. Try again.");
        setLoading(false);
        return;
      }
      setMnemonic(decrypted || "");
      setShowPasswordPrompt(false);
      // handleSend will be called in useEffect after mnemonic is set
    } catch (err: any) {
      setLoading(false);
      setPasswordError(sendErrorMessage(err, "Failed to unlock wallet."));
    } finally {
      unlockInProgressRef.current = false;
    }
  }

  React.useEffect(() => {
    // Only trigger send if mnemonic is set and password prompt is closed
    if (mnemonic && !showPasswordPrompt && masterPassword) {
      setWaiting(true);
      handleSend();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mnemonic, showPasswordPrompt]);

  return (
    <div className="wallet-send-overlay fixed inset-0 z-50 flex items-center justify-center w-screen h-screen bg-black/70 backdrop-blur-md p-3 sm:p-6">
      <div className="wallet-send-sheet w-full max-w-xl max-h-[94vh] bg-gold-cardside p-5 sm:p-7 m-0 rounded-2xl overflow-y-auto flex flex-col">
        <div className="wallet-send-header flex items-center justify-between mb-5">
          <div className="flex items-center">
            {token && token.symbol.toUpperCase() !== "USDT" ? (
              <span className="wallet-token-icon mr-2" aria-hidden="true">
                {token.symbol.slice(0, 1).toUpperCase()}
              </span>
            ) : (
              <img
                src={
                  token?.symbol.toUpperCase() === "USDT"
                    ? "/cryptos/tether-usdt-logo.svg"
                    : networkIcon(chain)
                }
                alt={assetSymbol}
                title={assetSymbol}
                className="w-8 h-8 mr-2 inline-block align-middle"
              />
            )}
            <div>
              <div className="align-middle text-lg font-semibold">Send {assetSymbol}</div>
              <div className="text-[11px] text-gray-500">
                Network: {networkName(chain)}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={closeSend}
            className="wallet-icon-button"
            aria-label="Close send form"
            disabled={loading || waiting}
          >
            <X size={20} />
          </button>
        </div>
        {waiting && !successTransfer && <div className="text-gray-600 mb-3">Waiting for confirmation...</div>}
        {error && <div className="text-red-500 mb-3">{error}</div>}
        {txid && (
          <div className="text-green-600 mb-3">
            Success!<br />
            {sendNotice && (
              <span className="text-amber-600">{sendNotice}</span>
            )}
          </div>
        )}
        {!successTransfer ? (
          <>
            {token && (
              <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">
                This is a contract token on <strong>{networkName(chain)}</strong>.
                The recipient wallet must support this exact network. Sending {token.symbol} on the wrong network may result in permanent loss.
              </div>
            )}
            {token && chain === "TRX" && (
              <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">
                The gas fees for TRON network are very high. If your wallet has not enough energy, the transaction will fail and your TRX will be lost.
              </div>
            )}
            <div className="wallet-send-field mb-4">
              <label className="block mb-1 font-medium">Recipient Address</label>
              <p className="text-[12px] text-gray-600 mt-2 mb-2">Check recipient address carefully before sending. Crypto transactions are irreversible.</p>
              <div className="flex gap-2">
                <input
                  className="wallet-send-input"
                  placeholder="Recipient Address"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  id="recipient-input"
                  autoComplete="off"
                  disabled={loading || waiting}
                />
                <button
                  type="button"
                  className="wallet-scan-button"
                  title="Scan QR"
                  onClick={() => setShowQrScanner(true)}
                  disabled={loading || waiting}
                >
                  <QrCodeIcon className="w-6 h-6" />
                </button>
              </div>
            </div>

            <div className="wallet-send-field mb-4">
              <label className="block mb-1 font-medium">Amount</label>
              <div className="flex gap-2 items-center">
                <input
                  className="wallet-send-input"
                  placeholder="Amount"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  inputMode="decimal"
                  min="0"
                  disabled={loading || waiting}
                />
                <span className="text-xs text-gray-600 whitespace-nowrap">
                  {assetSymbol}
                </span>
              </div>
              <div className="flex flex-wrap gap-2 mt-2">
                <Button
                  variant="outline"
                  type="button"
                  className="px-2 py-1 rounded text-xs"
                  onClick={() => setAmount((balance || 0).toString())}
                  disabled={loading || waiting}
                >
                  Max
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  className="px-2 py-1 rounded text-xs"
                  onClick={() => setAmount(((balance || 0) * 0.1).toFixed(6).replace(/\.?0+$/, ""))}
                  disabled={loading || waiting}
                >
                  10%
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  className="px-2 py-1 rounded text-xs"
                  onClick={() => setAmount(((balance || 0) * 0.25).toFixed(6).replace(/\.?0+$/, ""))}
                  disabled={loading || waiting}
                >
                  25%
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  className="px-2 py-1 rounded text-xs"
                  onClick={() => setAmount(((balance || 0) * 0.5).toFixed(6).replace(/\.?0+$/, ""))}
                  disabled={loading || waiting}
                >
                  50%
                </Button>
                <Button
                  variant="outline"
                  type="button"
                  className="px-2 py-1 rounded text-xs"
                  onClick={() => setAmount(((balance || 0) * 0.75).toFixed(6).replace(/\.?0+$/, ""))}
                  disabled={loading || waiting}
                >
                  75%
                </Button>
              </div>
              <div className="text-xs text-gray-500 mt-1">
                Balance: {balance} {assetSymbol}
              </div>
            </div>
          </>
        ) : (
          <div className="wallet-send-success bg-gold-cardback rounded-xl shadow p-5 mb-3 flex flex-col gap-3 border border-green-200">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-700">Sender:</span>
              <span className="font-mono text-gray-600 dark:text-gray-100">
                {fromAddress.slice(0, 6)}...{fromAddress.slice(-6)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-700">Receiver:</span>
              <span className="font-mono text-gray-600 dark:text-gray-100">
                {recipient.slice(0, 6)}...{recipient.slice(-6)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-700">Amount:</span>
              <span className="font-mono text-green-700">
                {amount}{" "}
                {assetSymbol}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-gray-700">Chain:</span>
              <span className="font-mono text-blue-700">{chain}</span>
            </div>
            <div>
              <span className="font-semibold text-gray-700">TXID:</span>
              <pre className="break-all whitespace-pre-wrap text-xs bg-gray-100 rounded p-2 mt-1 text-gray-800">
                {txid?.match(/.{1,32}/g)?.join("\n")}
              </pre>
            </div>
            <div className="mt-6 flex flex-col sm:flex-row justify-center items-stretch gap-2">
              <Button
                className="w-auto ml-2 mr-2"
                asChild
              >
                <a
                  href={explorerAddress(chain, fromAddress)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <History className="ml-2 mr-2 h-4 w-4" /> Activity
                </a>
              </Button>
            </div>
          </div>
        )}
        {/* QR Scanner Modal */}
        {showQrScanner && (
          <WalletQRScanner
            onAddressDetected={setRecipient}
            onClose={() => setShowQrScanner(false)}
            onSuccess={() => setShowQrScanner(false)}
          />
        )}
        <div className="h-8" />
        <div className="wallet-send-footer grid grid-cols-2 gap-3 mt-5">
          <Button
            className="px-4 py-2 rounded"
            onClick={closeSend}
            disabled={loading || waiting}
          >
            Cancel
          </Button>
            <Button
              disabled={
              loading ||
              waiting ||
              successTransfer ||
              !fromAddress ||
              !recipient ||
              !amount
              }
              className="px-4 py-2 rounded"
              style={{ zIndex: showQrScanner ? 10 : undefined, position: showQrScanner ? "relative" : undefined }}
              onClick={() => setShowPasswordPrompt(true)}
            >
              <Send className="ml-2 mr-2 h-4 w-4" /> {loading || waiting ? "Sending..." : "Send"}
            </Button>
        </div>
      </div>

      {showPasswordPrompt && (
        <div className="fixed inset-0 bg-black/60 z-60 flex items-center justify-center">
          <form
            className="wallet-password-modal bg-gold-card p-6 rounded-2xl w-[min(350px,calc(100vw-2rem))] shadow-xl flex flex-col gap-3"
            onSubmit={handlePasswordSubmit}
          >
            <h3 className="text-lg font-bold mb-2">Enter Password</h3>
            <input
              type="password"
              className="border p-2 w-full rounded"
              placeholder="Password"
              value={masterPassword}
              onChange={(e) => setMasterPassword(e.target.value)}
              autoFocus
              disabled={loading || waiting}
            />
            {passwordError && (
              <div className="text-red-500">{passwordError}</div>
            )}
            <div className="flex justify-end gap-2 mt-2">
              <Button
                type="button"
                className="px-3 py-1 bg-gray-300 rounded"
                disabled={loading || waiting}
                onClick={() => {
                  setShowPasswordPrompt(false);
                  setMasterPassword("");
                  setPasswordError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="px-3 py-1 bg-blue-600 text-white rounded"
                disabled={!masterPassword || loading || waiting}
              >
                {loading || waiting ? "Sending..." : "Unlock & Send"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
