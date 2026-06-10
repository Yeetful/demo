"use client";

import { useState } from "react";

interface Place {
  name: string;
  rating?: string;
  num_reviews?: string;
  ranking?: string;
}
interface Receipt {
  endpoint: string;
  network?: string;
  txHash?: string;
}
interface AgentResult {
  destination: string;
  briefing: string;
  places: Place[];
  receipts: Receipt[];
  paidCalls: number;
  estimatedSpendUsd: number;
}

export default function Home() {
  const [destination, setDestination] = useState("");
  const [category, setCategory] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AgentResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!destination.trim() || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ destination, category: category || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Agent run failed.");
      setResult(data as AgentResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <p className="eyebrow">yeetful · x402 demo</p>
      <h1>
        One wallet<span className="dot">.</span> Two paid agents<span className="dot">.</span>
      </h1>
      <p className="sub">
        Name a place. The agent pays TripAdvisor for the local data and pays Yeetful&apos;s Claude to
        write the briefing — both over x402, settled in USDC on Base. No API keys.
      </p>

      <form onSubmit={run}>
        <input
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          placeholder="e.g. Lisbon, or best restaurants in Tokyo"
          aria-label="destination"
        />
        <div className="row">
          <select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="category">
            <option value="">Everything</option>
            <option value="attractions">Attractions</option>
            <option value="restaurants">Restaurants</option>
            <option value="hotels">Hotels</option>
          </select>
          <button type="submit" disabled={loading || !destination.trim()}>
            {loading ? "Paying & researching…" : "Run the agent"}
          </button>
        </div>
      </form>

      {loading && <p className="log">Signing x402 payments and calling both services…</p>}
      {error && <div className="error">{error}</div>}

      {result && (
        <>
          <div className="card">
            <h2>Briefing · {result.destination}</h2>
            <div className="briefing">{result.briefing}</div>
          </div>

          {result.places.length > 0 && (
            <div className="card">
              <h2>Places</h2>
              {result.places.map((p, i) => (
                <div key={i} className="place">
                  <div>{p.name}</div>
                  <div className="meta">
                    {p.rating ? `${p.rating}★ · ${p.num_reviews ?? "?"} reviews` : "—"}
                    {p.ranking ? ` · ${p.ranking}` : ""}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="receipts mono">
            <div className="total">
              Paid {result.paidCalls} x402 calls · ~${result.estimatedSpendUsd} USDC on Base
            </div>
            {result.receipts.map((r, i) => (
              <div key={i} className="line">
                ✓ {r.endpoint}
                {r.txHash ? ` · tx ${r.txHash}` : ""}
              </div>
            ))}
          </div>
        </>
      )}

      <footer>
        Pays{" "}
        <a href="https://agentic.market/services/tripadvisor-content-api-readme-io">TripAdvisor</a> and{" "}
        <a href="https://agentic.market/services/anthropic-yeetful-com">Yeetful&apos;s Anthropic MCP</a>{" "}
        over x402. Run it from the terminal with <span className="mono">npm run agent -- &quot;Lisbon&quot;</span>.
      </footer>
    </main>
  );
}
