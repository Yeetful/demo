# yeetful · x402 travel agent

A tiny agent that does real work by paying for it. Give it a place; it pays
**TripAdvisor** for the local data and pays **Yeetful's Anthropic inference**
to write the briefing — both over [x402](https://x402.org), settled in USDC on
Base. One wallet, two paid services, zero API keys.

| Service | What it does | Endpoint | Price |
| --- | --- | --- | --- |
| TripAdvisor Content API | location search + details | `https://tripadvisor.x402.paysponge.com/api/v1/...` | $0.01 / call |
| Yeetful Anthropic MCP | Claude Haiku 4.5 over MCP Streamable HTTP (`ask_claude`) | `https://anthropic.yeetful.com/api/mcp/mcp` | $0.01 / call |

## Spend-grant control plane (prototype)

The "agent expense account." A **grant** is a scoped authorization — an
allowlist, a per-call cap, a per-day cap, and an expiry — that gates an agent's
x402 spending, with a receipts ledger for the audit trail.

```ts
import { yeetful } from "./lib/yeetful";

const pay = yeetful(
  {
    id: "grant_travel",
    allow: ["tripadvisor.x402.paysponge.com", "anthropic.yeetful.com"],
    cap: { perCallUsd: 0.02, perDayUsd: 5.0 },
    expiresAt: Date.now() + 7 * 864e5,
  },
  { dryRun: true }, // enforce + ledger without spending
);

// throws GrantError('NOT_ALLOWED' | 'OVER_PER_CALL' | 'BUDGET_EXCEEDED' | 'EXPIRED')
const r = await pay("https://tripadvisor.x402.paysponge.com/api/v1/location/search?searchQuery=Lisbon");
```

Run the demo (dry-run spends nothing; `--live` settles the allowed calls):

```bash
npm run grant
npm run grant -- --live
```

This prototype has since been **productized as the [`yeetful`](https://www.npmjs.com/package/yeetful)
npm package** (`yeetful/agent`). The demo consumes it where they overlap: dry-run
still uses the local prototype (it can price-peek a 402 without paying — the SDK
always pays), while `--live` pays through the published SDK, so the demo
exercises exactly what an integrator installs. Smallest standalone integration:
[Yeetful/example-agent](https://github.com/Yeetful/example-agent).

**Why this matters:** the grant enforces policy in the *authorization* path, not
the *custody* path. The signer is pluggable — here it's the env burner, but in
production the same grant maps to an on-chain **Coinbase Smart Wallet Spend
Permission** / ERC-4337 session key. Funds move from the user's own wallet
straight to the seller; Yeetful issues the policy and keeps the ledger, and
never holds or moves the money. That's the control plane.

Both are x402-gated. The agent's wallet signs an EIP-3009 payment in response
to each `402 Payment Required`, so no keys or accounts are needed on either
service.

## Setup

```bash
cd demo
npm install
cp .env.example .env.local

# Generate a fresh burner wallet (prints a PRIVATE_KEY + address):
npm run wallet
```

Fund the printed address on **Base** with ~$1 of USDC and a few cents of ETH
for gas, then paste the `PRIVATE_KEY` line into `.env.local`.

> ⚠️ Use a burner. Anyone with the key controls the funds. Never use a wallet
> that holds real money.

## Run it from the terminal

```bash
npm run agent -- "Lisbon"
npm run agent -- "Tokyo" --category restaurants --top 3
```

You'll see the paid calls happen live, the briefing, and the on-chain payment
receipts (tx hashes) for everything the agent bought.

## Run the web app

```bash
npm run dev
# open http://localhost:3000
```

Type a destination, hit **Run the agent**, and watch it pay for data + inference
and return a briefing with receipts.

## How a run spends

A default run makes `1 search + topN details + 1 Claude` paid calls. With
`--top 3` that's **5 calls ≈ $0.05**. `MAX_PAID_CALLS` (in `.env.local`, default
`8`) is a hard ceiling — the agent refuses to start a run that could exceed it,
so a bad prompt can't drain the wallet.

## Layout

```
demo/
├─ lib/
│  ├─ wallet.ts        # loads PRIVATE_KEY, builds the x402-paying fetch
│  ├─ tripadvisor.ts   # paid TripAdvisor Content API client
│  ├─ claude.ts        # paid Yeetful Anthropic MCP client (JSON-RPC)
│  └─ agent.ts         # orchestrator: data → inference, with a spend guard
├─ scripts/
│  ├─ wallet.ts        # `npm run wallet`  — generate a burner
│  └─ run-agent.ts     # `npm run agent -- "<place>"`
└─ app/
   ├─ api/agent/route.ts
   └─ page.tsx         # the UI
```

## Publishing

Standard Next.js 16 app — deploy to Vercel (or any Node host) and set
`PRIVATE_KEY` as an environment variable. The agent libraries are server-only,
so the wallet key never reaches the browser.
