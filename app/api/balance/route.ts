import { NextRequest, NextResponse } from 'next/server';
const BASE_BALANCE_API_URL = process.env.BASE_BALANCE_API_URL || 'https://paynope.com/v1/balances/balance_check/';

export async function POST(req: NextRequest) {
  const addrMap: Record<string, string> = await req.json();
  const entries = Object.entries(addrMap).filter(([, address]) => Boolean(address));
  const bulkPayload = Object.fromEntries(entries);

  try {
    const bulkBase = BASE_BALANCE_API_URL.replace(/\/balance_check\/?$/, "/balance_check");
    const bulkResponse = await fetch(bulkBase, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(bulkPayload),
      cache: "no-store",
    });
    if (!bulkResponse.ok) {
      throw new Error(`Bulk balance request failed with ${bulkResponse.status}`);
    }
    return NextResponse.json(await bulkResponse.json());
  } catch (error) {
    return NextResponse.json(
      { error: "Balance service is temporarily unavailable." },
      { status: 502 },
    );
  }
}