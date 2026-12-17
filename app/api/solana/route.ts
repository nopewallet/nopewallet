import { NextRequest, NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";

const SOLANA_RPC_URL =
  process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";

export async function POST(req: NextRequest) {
  try {
    const { serializedTransaction, blockhash, lastValidBlockHeight } =
      await req.json();
    if (
      typeof serializedTransaction !== "string" ||
      typeof blockhash !== "string" ||
      typeof lastValidBlockHeight !== "number"
    ) {
      return NextResponse.json(
        {
          error:
            "A signed transaction, blockhash, and last valid block height are required",
        },
        { status: 400 },
      );
    }

    const transactionBytes = Buffer.from(serializedTransaction, "base64");
    if (transactionBytes.length === 0) {
      return NextResponse.json(
        { error: "The signed transaction is empty" },
        { status: 400 },
      );
    }

    const connection = new Connection(SOLANA_RPC_URL, "confirmed");
    const signature = await connection.sendRawTransaction(transactionBytes, {
      skipPreflight: false,
      preflightCommitment: "confirmed",
      maxRetries: 3,
    });
    const confirmation = await connection.confirmTransaction(
      { signature, blockhash, lastValidBlockHeight },
      "confirmed",
    );
    if (confirmation.value.err) {
      throw new Error(
        `Solana transaction failed: ${JSON.stringify(confirmation.value.err)}`,
      );
    }

    return NextResponse.json({ txid: signature });
  } catch (error) {
    console.error("Solana broadcast failed:", error);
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
