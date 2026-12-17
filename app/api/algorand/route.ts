import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const ALGOD_URL = (
  process.env.ALGORAND_ALGOD_URL ||
  "https://mainnet-api.algonode.cloud"
).replace(/\/$/, "");
const ALGOD_TOKEN = process.env.ALGORAND_ALGOD_TOKEN || "";

function algodHeaders(binary = false): HeadersInit {
  return {
    ...(binary ? { "Content-Type": "application/x-binary" } : {}),
    ...(ALGOD_TOKEN ? { "X-Algo-API-Token": ALGOD_TOKEN } : {}),
  };
}

async function algod(path: string, init?: RequestInit) {
  const response = await fetch(`${ALGOD_URL}${path}`, {
    ...init,
    headers: {
      ...algodHeaders(Buffer.isBuffer(init?.body)),
      ...init?.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = text;
  }
  if (!response.ok) {
    const message =
      typeof payload === "object" && payload &&
      "message" in payload &&
      typeof payload.message === "string"
        ? payload.message
        : `Algorand node returned HTTP ${response.status}`;
    throw new Error(message);
  }
  return payload;
}

export async function GET(request: NextRequest) {
  try {
    const address = request.nextUrl.searchParams.get("address");
    if (address) {
      const account = await algod(`/v2/accounts/${encodeURIComponent(address)}`);
      if (
        !account ||
        typeof account !== "object" ||
        typeof (account as Record<string, unknown>).amount !== "number"
      ) {
        throw new Error("The Algorand node returned an invalid account response.");
      }
      const accountData = account as Record<string, number>;
      return NextResponse.json({
        balanceMicroAlgos: accountData.amount,
        minimumBalanceMicroAlgos: accountData["min-balance"] ?? 100_000,
      });
    }
    const params = await algod("/v2/transactions/params");
    const paramsData =
      params && typeof params === "object"
        ? params as Record<string, unknown>
        : null;
    if (
      !paramsData ||
      typeof paramsData["last-round"] !== "number" ||
      typeof paramsData["genesis-hash"] !== "string" ||
      typeof paramsData["genesis-id"] !== "string" ||
      typeof paramsData["min-fee"] !== "number"
    ) {
      throw new Error("The Algorand node returned invalid transaction parameters.");
    }
    return NextResponse.json({
      fee: paramsData["min-fee"],
      minFee: paramsData["min-fee"],
      firstRound: paramsData["last-round"],
      lastRound: paramsData["last-round"] + 1_000,
      genesisHash: paramsData["genesis-hash"],
      genesisId: paramsData["genesis-id"],
    });
  } catch (error) {
    console.error("Algorand read failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Algorand is unavailable." },
      { status: 502 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const { signedTransaction } = await request.json();
    if (typeof signedTransaction !== "string") {
      return NextResponse.json(
        { error: "A signed Algorand transaction is required." },
        { status: 400 },
      );
    }
    const bytes = Buffer.from(signedTransaction, "base64");
    if (!bytes.length || bytes.length > 4096) {
      return NextResponse.json(
        { error: "The signed Algorand transaction is invalid." },
        { status: 400 },
      );
    }
    const result = await algod("/v2/transactions", {
      method: "POST",
      body: bytes,
    });
    if (
      !result ||
      typeof result !== "object" ||
      typeof (result as Record<string, unknown>).txId !== "string"
    ) {
      throw new Error("The Algorand node did not return a transaction ID.");
    }
    return NextResponse.json({
      txid: (result as Record<string, string>).txId,
    });
  } catch (error) {
    console.error("Algorand broadcast failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Algorand broadcast failed." },
      { status: 502 },
    );
  }
}
