import { NextRequest, NextResponse } from "next/server";
import { ethers } from "ethers";

const CHAIN_IDS: Record<string, number> = {
  ETH: 1,
  BNB: 56,
  AVAX: 43114,
  BASE: 8453,
  POL: 137,
};

const RPC_URLS: Record<string, string[]> = {
  ETH: [
    process.env.ETH_RPC_URL || "https://ethereum-rpc.publicnode.com",
    "https://eth.drpc.org",
  ],
  BNB: [
    process.env.BNB_RPC_URL || "https://bsc-rpc.publicnode.com",
    "https://bsc-dataseed.binance.org",
  ],
  AVAX: [
    process.env.AVAX_RPC_URL ||
      "https://avalanche-c-chain-rpc.publicnode.com",
    "https://api.avax.network/ext/bc/C/rpc",
  ],
  BASE: [
    process.env.BASE_RPC_URL || "https://base-rpc.publicnode.com",
    "https://mainnet.base.org",
  ],
  POL: [
    process.env.POL_RPC_URL || "https://polygon-bor-rpc.publicnode.com",
    "https://polygon.drpc.org",
  ],
};

type RpcResponse = {
  result?: string;
  error?: { code?: number; message?: string } | string;
};

async function callRpc(
  chain: string,
  method: string,
  params: string[],
): Promise<string> {
  let lastError = "RPC request failed";
  for (const rpcUrl of RPC_URLS[chain]) {
    try {
      const response = await fetch(rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      const responseText = await response.text();
      let payload: RpcResponse;
      try {
        payload = JSON.parse(responseText) as RpcResponse;
      } catch {
        lastError = `RPC provider returned HTTP ${response.status} with a non-JSON response`;
        continue;
      }
      if (!response.ok || payload.error || !payload.result) {
        const rpcError =
          typeof payload.error === "string"
            ? payload.error
            : payload.error?.message;
        lastError = rpcError || `RPC returned HTTP ${response.status}`;
        continue;
      }
      return payload.result;
    } catch (error) {
      lastError =
        error instanceof Error &&
        !/unexpected token|not valid json/i.test(error.message)
          ? error.message
          : "RPC provider is temporarily unavailable";
    }
  }
  throw new Error(lastError);
}

export async function POST(req: NextRequest) {
  try {
    const { chain, signedTransaction } = await req.json();
    if (typeof chain !== "string" || !CHAIN_IDS[chain]) {
      return NextResponse.json({ error: "Unsupported EVM chain" }, { status: 400 });
    }
    if (
      typeof signedTransaction !== "string" ||
      !signedTransaction.startsWith("0x")
    ) {
      return NextResponse.json(
        { error: "A signed transaction is required" },
        { status: 400 },
      );
    }

    const parsedTransaction = ethers.utils.parseTransaction(signedTransaction);
    if (!parsedTransaction.from) {
      return NextResponse.json(
        { error: "The transaction signature is invalid" },
        { status: 400 },
      );
    }
    const signedChainId = parsedTransaction.chainId ?? 0;
    if (signedChainId !== CHAIN_IDS[chain]) {
      return NextResponse.json(
        { error: "Signed transaction does not match the selected network" },
        { status: 400 },
      );
    }

    const networkHex = await callRpc(chain, "eth_chainId", []);
    const networkChainId = Number.parseInt(networkHex, 16);
    if (networkChainId !== CHAIN_IDS[chain]) {
      return NextResponse.json(
        { error: "The configured network RPC returned the wrong chain" },
        { status: 502 },
      );
    }

    const hash = await callRpc(chain, "eth_sendRawTransaction", [
      signedTransaction,
    ]);
    return NextResponse.json({ hash });
  } catch (error) {
    console.error("EVM broadcast failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "The transaction could not be broadcast",
      },
      { status: 502 },
    );
  }
}
