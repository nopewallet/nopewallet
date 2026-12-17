import { NextRequest, NextResponse } from "next/server";
import {
  getQrlBalance,
  getQrlOts,
  prepareQrlTransfer,
  pushQrlTransaction,
} from "@/lib/qrlGrpc";

export const runtime = "nodejs";

const DEFAULT_QRL_FEE_SHOR = 1_000_000n;

function parseShor(value: unknown): bigint {
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new Error("A non-negative integer Shor amount is required.");
  }
  return BigInt(value);
}

export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address") || "";
  if (!/^Q[0-9a-f]{78}$/i.test(address)) {
    return NextResponse.json({ error: "Invalid QRL address." }, { status: 400 });
  }
  try {
    const [balanceShor, ots] = await Promise.all([
      getQrlBalance(address),
      getQrlOts(address),
    ]);
    return NextResponse.json({
      balanceShor: balanceShor.toString(),
      nextOtsIndex: ots.nextIndex,
      otsFound: ots.found,
      feeShor: DEFAULT_QRL_FEE_SHOR.toString(),
    });
  } catch (error) {
    console.error("QRL read failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "QRL network is unavailable." },
      { status: 502 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const payload = await request.json();
    if (payload.action === "prepare") {
      const amountShor = parseShor(payload.amountShor);
      const feeShor = payload.feeShor === undefined
        ? DEFAULT_QRL_FEE_SHOR
        : parseShor(payload.feeShor);
      if (
        typeof payload.sender !== "string" ||
        typeof payload.recipient !== "string" ||
        typeof payload.publicKeyHex !== "string"
      ) {
        return NextResponse.json({ error: "Incomplete QRL transaction." }, { status: 400 });
      }
      if (amountShor <= 0n) {
        throw new Error("QRL amount must be greater than zero.");
      }
      const transaction = await prepareQrlTransfer({
        sender: payload.sender,
        recipient: payload.recipient,
        amountShor,
        feeShor,
        publicKeyHex: payload.publicKeyHex,
      });
      return NextResponse.json(transaction);
    }

    if (payload.action === "broadcast") {
      if (
        typeof payload.transaction !== "string" ||
        typeof payload.signatureHex !== "string" ||
        typeof payload.transactionHashHex !== "string"
      ) {
        return NextResponse.json(
          { error: "A signed QRL transaction is required." },
          { status: 400 },
        );
      }
      const result = await pushQrlTransaction(payload);
      return NextResponse.json({ txid: result.transactionHash });
    }

    return NextResponse.json({ error: "Unsupported QRL action." }, { status: 400 });
  } catch (error) {
    console.error("QRL transaction failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "QRL transaction failed." },
      { status: 502 },
    );
  }
}
