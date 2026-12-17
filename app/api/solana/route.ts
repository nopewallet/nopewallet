import { NextRequest, NextResponse } from "next/server";
import { Connection, SendTransactionError } from "@solana/web3.js";

const SOLANA_RPC_URL =
  process.env.SOLANA_RPC_URL || "https://solana-rpc.publicnode.com";

function solanaErrorMessage(error: unknown): string {
  if (error instanceof SendTransactionError) {
    if (/insufficient funds for rent/i.test(error.message)) {
      return "Insufficient SOL for rent and network fees. Leave enough SOL in the sender account and, for a new recipient token account, fund the associated account rent.";
    }
    if (/insufficient funds/i.test(error.message)) {
      return "Insufficient SOL for this transfer and its network fees.";
    }
    return "Solana rejected the transaction during simulation. Check the recipient, token account, and SOL balance for network fees.";
  }
  if (error instanceof Error) {
    if (/403|access denied|forbidden/i.test(error.message)) {
      return "The Solana RPC provider refused the request. Try again or configure a dedicated RPC endpoint.";
    }
    if (/failed to fetch|fetch failed|ECONN|ETIMEDOUT|timeout/i.test(error.message)) {
      return "The Solana network service is temporarily unavailable. Please try again.";
    }
    if (/blockhash not found|block height exceeded/i.test(error.message)) {
      return "The Solana transaction expired. Please try sending it again.";
    }
    return error.message;
  }
  return "The Solana transaction could not be broadcast.";
}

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
    let signature: string;
    try {
      signature = await connection.sendRawTransaction(transactionBytes, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });
    } catch (error) {
      throw error;
    }

    try {
      const confirmation = await connection.confirmTransaction(
        { signature, blockhash, lastValidBlockHeight },
        "confirmed",
      );
      if (confirmation.value.err) {
        return NextResponse.json(
          {
            error: "Solana confirmed that the submitted transaction failed.",
            txid: signature,
            status: "failed",
          },
          { status: 422 },
        );
      }
      return NextResponse.json({
        txid: signature,
        status: "confirmed",
      });
    } catch (error) {
      const status = await connection
        .getSignatureStatuses([signature], { searchTransactionHistory: true })
        .catch(() => null);
      const transactionStatus = status?.value[0];
      if (transactionStatus?.err) {
        return NextResponse.json(
          {
            error: "Solana confirmed that the submitted transaction failed.",
            txid: signature,
            status: "failed",
          },
          { status: 422 },
        );
      }
      if (
        transactionStatus?.confirmationStatus === "confirmed" ||
        transactionStatus?.confirmationStatus === "finalized"
      ) {
        return NextResponse.json({
          txid: signature,
          status: transactionStatus.confirmationStatus,
        });
      }
      console.warn(
        `Solana transaction submitted but confirmation is pending: ${signature}`,
      );
      return NextResponse.json(
        {
          txid: signature,
          status: "submitted",
          warning:
            "The transaction was submitted successfully but confirmation is still pending.",
        },
        { status: 202 },
      );
    }
  } catch (error) {
    const message = solanaErrorMessage(error);
    if (error instanceof SendTransactionError) {
      console.error("Solana broadcast rejected:", message);
    } else {
      console.error("Solana broadcast failed:", message);
    }
    return NextResponse.json(
      { error: message },
      { status: error instanceof SendTransactionError ? 400 : 502 },
    );
  }
}
