import { NextRequest, NextResponse } from 'next/server';
import { getQrlBalance } from "@/lib/qrlGrpc";

export const runtime = "nodejs";

const BASE_BALANCE_API_URL = process.env.BASE_BALANCE_API_URL || 'https://paynope.com/v1/balances/balance_check/';
const ALGOD_URL = (
  process.env.ALGORAND_ALGOD_URL ||
  "https://mainnet-api.algonode.cloud"
).replace(/\/$/, "");
const ALGOD_TOKEN = process.env.ALGORAND_ALGOD_TOKEN || "";
const BASE_PRICE_API_URL =
  process.env.BASE_PRICE_API_URL || "https://paynope.com/v1/prices/";
const BALANCE_FRESH_CACHE_MS = 15_000;
const BALANCE_STALE_CACHE_MS = 10 * 60_000;

type BalanceCacheEntry<T> = {
  value: T;
  updatedAt: number;
};

const balanceCache = new Map<string, BalanceCacheEntry<unknown>>();
const balanceInFlight = new Map<string, Promise<unknown>>();

async function cachedBalance<T>(
  key: string,
  load: () => Promise<T>,
): Promise<T> {
  const cached = balanceCache.get(key);
  if (cached && Date.now() - cached.updatedAt <= BALANCE_FRESH_CACHE_MS) {
    return cached.value as T;
  }

  const pending = balanceInFlight.get(key);
  if (pending) return pending as Promise<T>;

  const request = load()
    .then((value) => {
      if (balanceCache.size > 500) {
        const now = Date.now();
        for (const [cacheKey, entry] of balanceCache) {
          if (now - entry.updatedAt > BALANCE_STALE_CACHE_MS) {
            balanceCache.delete(cacheKey);
          }
        }
      }
      balanceCache.set(key, { value, updatedAt: Date.now() });
      return value;
    })
    .catch((error) => {
      if (
        cached &&
        Date.now() - cached.updatedAt <= BALANCE_STALE_CACHE_MS
      ) {
        console.warn(`Using stale ${key} balance after provider failure.`, error);
        return cached.value as T;
      }
      throw error;
    })
    .finally(() => {
      balanceInFlight.delete(key);
    });
  balanceInFlight.set(key, request);
  return request;
}

async function priceFor(coinId: string): Promise<number | null> {
  if (coinId === "algorand") {
    try {
      const response = await fetch(BASE_PRICE_API_URL, {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return null;
      const data = await response.json() as Record<string, number>;
      const price = data.algorand;
      return typeof price === "number" && Number.isFinite(price) ? price : null;
    } catch {
      return null;
    }
  }
  try {
    const response = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(coinId)}&vs_currencies=usd`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!response.ok) return null;
    const data = await response.json() as Record<string, { usd?: number }>;
    const price = data[coinId]?.usd;
    return typeof price === "number" && Number.isFinite(price) ? price : null;
  } catch {
    return null;
  }
}

async function algorandBalance(address: string) {
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(
        `${ALGOD_URL}/v2/accounts/${encodeURIComponent(address)}`,
        {
          headers: ALGOD_TOKEN ? { "X-Algo-API-Token": ALGOD_TOKEN } : undefined,
          cache: "no-store",
          signal: AbortSignal.timeout(5_000),
        },
      );
      if (response.ok || (response.status !== 429 && response.status < 500)) break;
    } catch {
      response = null;
    }
    const retryAfter = Number(response?.headers.get("retry-after") || "0");
    if (attempt < 1) {
      await new Promise((resolve) => setTimeout(
        resolve,
        Math.min(2_000, retryAfter > 0 ? retryAfter * 1_000 : 250 * (attempt + 1)),
      ));
    }
  }
  let amount: number | undefined;
  if (response?.ok) {
    const payload = await response.json() as { amount?: number };
    amount = payload.amount;
  }
  if (typeof amount !== "number") {
    try {
      const fallbackBase =
        BASE_BALANCE_API_URL.replace(/\/balance_check\/?$/, "/balance_check");
      const fallback = await fetch(fallbackBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ALGO: address }),
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (fallback.ok) {
        const payload = await fallback.json() as {
          ALGO?: { balance?: number; error?: string };
        };
        if (
          typeof payload.ALGO?.balance === "number" &&
          !payload.ALGO.error
        ) {
          amount = payload.ALGO.balance * 1e6;
        }
      }
    } catch {
      // The primary provider failure is reported below.
    }
  }
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new Error(
      `Algorand balance providers failed with ${response?.status ?? "no response"}`,
    );
  }
  const [rawPrice] = await Promise.all([priceFor("algorand")]);
  const displayBalance = amount / 1e6;
  return {
    balance: displayBalance,
    price: rawPrice ?? undefined,
    usd: rawPrice === null ? undefined : displayBalance * rawPrice,
  };
}

export async function POST(req: NextRequest) {
  const addrMap: Record<string, string> = await req.json();
  const entries = Object.entries(addrMap).filter(
    ([chain, address]) => Boolean(address) && chain !== "ALGO" && chain !== "QRL",
  );
  const bulkPayload = Object.fromEntries(entries);

  try {
    const result: Record<string, unknown> = {};
    const failures: Record<string, string> = {};
    const providerReads: Array<{
      provider: string;
      read: Promise<unknown>;
      apply: (value: unknown) => void;
    }> = [];

    if (entries.length) {
      const bulkBase = BASE_BALANCE_API_URL.replace(/\/balance_check\/?$/, "/balance_check");
      providerReads.push({
        provider: "OTHER",
        read: fetch(bulkBase, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bulkPayload),
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        }).then(async (response) => {
          if (!response.ok) {
            throw new Error(`Primary balance provider failed with ${response.status}`);
          }
          return response.json();
        }),
        apply: (value) => {
          if (value && typeof value === "object") {
            Object.assign(result, value);
          } else {
            throw new Error("Primary balance provider returned an invalid response.");
          }
        },
      });
    }

    if (typeof addrMap.ALGO === "string" && addrMap.ALGO) {
      providerReads.push({
        provider: "ALGO",
        read: cachedBalance(
          `algo:${addrMap.ALGO}`,
          () => algorandBalance(addrMap.ALGO),
        ),
        apply: (value) => {
          result.ALGO = value;
        },
      });
    }
    if (typeof addrMap.QRL === "string" && addrMap.QRL) {
      providerReads.push({
        provider: "QRL",
        read: cachedBalance(
          `qrl:${addrMap.QRL}`,
          () => Promise.all([
            getQrlBalance(addrMap.QRL),
            priceFor("quantum-resistant-ledger"),
          ]).then(([balanceShor, price]) => ({
            balanceShor,
            price,
          })),
        ),
        apply: (value) => {
          const { balanceShor, price } = value as {
            balanceShor: bigint;
            price: number | null;
          };
          result.QRL = {
            balance: Number(balanceShor) / 1e9,
            price: price ?? undefined,
            usd: price === null
              ? undefined
              : Number(balanceShor) / 1e9 * price,
          };
        },
      });
    }

    const settled = await Promise.allSettled(
      providerReads.map(async ({ read, apply }) => {
        apply(await read);
      }),
    );
    settled.forEach((entry, index) => {
      if (entry.status !== "rejected") return;
      failures[providerReads[index].provider] = entry.reason instanceof Error
        ? entry.reason.message
        : String(entry.reason);
    });
    if (!Object.keys(result).length) {
      throw new Error(
        Object.values(failures).join("; ") ||
        "No balance provider returned a result.",
      );
    }
    if (Object.keys(failures).length) {
      console.warn("Partial balance refresh:", failures);
    }
    const response = NextResponse.json(result);
    if (Object.keys(failures).length) {
      response.headers.set("X-Nopewallet-Balance-Partial", "1");
      response.headers.set(
        "X-Nopewallet-Balance-Failed-Providers",
        Object.keys(failures).join(","),
      );
    }
    return response;
  } catch (error) {
    console.error("Balance refresh failed:", error);
    return NextResponse.json(
      { error: "Balance service is temporarily unavailable." },
      { status: 502 },
    );
  }
}