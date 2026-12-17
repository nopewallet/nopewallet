"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { ArrowDownRight, ArrowUpRight, Loader2 } from "lucide-react";

const RANGE_OPTIONS = [
  { label: "1H", value: 3600 },
  { label: "4H", value: 14400 },
  { label: "1D", value: 86400 },
  { label: "1W", value: 604800 },
] as const;

const cryptoNames: Record<string, string> = {
  SOL: "solana",
  BTC: "bitcoin",
  ETH: "ethereum",
  TRX: "tron",
  BNB: "binancecoin",
  AVAX: "avalanche",
  BASE: "base",
  POL: "polygon",
};

function formatPrice(value: number) {
  const decimals = value < 1 ? 4 : value < 100 ? 2 : 2;
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

function formatTimestamp(timestamp: number, range: number) {
  return new Date(timestamp).toLocaleString([], range >= 86400
    ? { month: "short", day: "numeric" }
    : { hour: "2-digit", minute: "2-digit" });
}

export default function CryptoChart({ cryptoId }: { cryptoId: string }) {
  const [history, setHistory] = useState<{ timestamp: number; price: number }[]>([]);
  const [range, setRange] = useState<number>(RANGE_OPTIONS[2].value);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const cryptoName = cryptoNames[cryptoId] || cryptoId;

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        setError(null);
        const res = await fetch(`/api/history?cryptoName=${encodeURIComponent(cryptoName)}`);
        if (!res.ok) throw new Error("Price history is temporarily unavailable.");
        const raw = await res.json();
        if (!Array.isArray(raw)) throw new Error("Price history has an invalid format.");

        const sorted = raw
          .map((item: { price_usd?: number; recorded_at?: number }) => ({
            price: Number(item.price_usd),
            timestamp: Number(item.recorded_at) * 1000,
          }))
          .filter((item) => Number.isFinite(item.price) && Number.isFinite(item.timestamp))
          .sort((a, b) => a.timestamp - b.timestamp);

        if (active) setHistory(sorted);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Price history is temporarily unavailable.");
          setHistory([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    setLoading(true);
    void load();
    const interval = window.setInterval(load, 30000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [cryptoName]);

  const filtered = useMemo(() => {
    if (!history.length) return [];
    const latestTimestamp = history[history.length - 1].timestamp;
    return history.filter(item => item.timestamp >= latestTimestamp - range * 1000);
  }, [history, range]);

  const firstPrice = filtered[0]?.price;
  const latestPrice = filtered[filtered.length - 1]?.price;
  const change = firstPrice && latestPrice
    ? ((latestPrice - firstPrice) / firstPrice) * 100
    : 0;
  const isPositive = change >= 0;

  return (
    <div className="wallet-market-chart">
      <div className="wallet-chart-summary">
        <div>
          <p className="wallet-eyebrow">{cryptoId} market price</p>
          <div className="wallet-chart-price">
            {latestPrice ? formatPrice(latestPrice) : "—"}
          </div>
          {filtered.length > 1 && (
            <div className={`wallet-chart-change ${isPositive ? "positive" : "negative"}`}>
              {isPositive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
              {isPositive ? "+" : ""}{change.toFixed(2)}%
              <span>for selected period</span>
            </div>
          )}
        </div>
        <div className="wallet-chart-ranges" aria-label="Chart range">
          {RANGE_OPTIONS.map(option => (
            <button
              key={option.value}
              type="button"
              className={range === option.value ? "active" : ""}
              onClick={() => setRange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div className="wallet-chart-canvas">
        {loading && !history.length ? (
          <div className="wallet-chart-state">
            <Loader2 size={22} className="animate-spin" />
            Loading market history
          </div>
        ) : error ? (
          <div className="wallet-chart-state wallet-chart-error">{error}</div>
        ) : filtered.length > 1 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={filtered} margin={{ top: 10, right: 4, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id={`wallet-price-${cryptoId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={isPositive ? "#42d6ad" : "#fb7185"} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={isPositive ? "#42d6ad" : "#fb7185"} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="rgba(148,163,184,0.12)" strokeDasharray="4 6" />
              <XAxis
                dataKey="timestamp"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                axisLine={false}
                tickLine={false}
                minTickGap={42}
                tick={{ fill: "#7c8799", fontSize: 10 }}
                tickFormatter={timestamp => formatTimestamp(timestamp, range)}
              />
              <YAxis
                orientation="right"
                domain={["dataMin - dataMin * 0.002", "dataMax + dataMax * 0.002"]}
                axisLine={false}
                tickLine={false}
                width={68}
                tick={{ fill: "#7c8799", fontSize: 10 }}
                tickFormatter={value => formatPrice(Number(value))}
              />
              <Tooltip
                cursor={{ stroke: "rgba(148,163,184,0.3)", strokeDasharray: "4 4" }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.[0]) return null;
                  const value = Number(payload[0].value);
                  return (
                    <div className="wallet-chart-tooltip">
                      <strong>{formatPrice(value)}</strong>
                      <span>{new Date(Number(label)).toLocaleString()}</span>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="price"
                stroke={isPositive ? "#42d6ad" : "#fb7185"}
                strokeWidth={2.4}
                fill={`url(#wallet-price-${cryptoId})`}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <div className="wallet-chart-state">
            Not enough market data for this range.
          </div>
        )}
      </div>
    </div>
  );
}
