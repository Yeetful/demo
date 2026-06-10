#!/usr/bin/env tsx
/**
 * Spend-grant control-plane demo.
 *
 *   npm run grant            # dry-run: enforce + ledger, spends NOTHING
 *   npm run grant -- --live  # actually settle the allowed calls (needs PRIVATE_KEY)
 *
 * Shows the "agent expense account": one scoped grant gates an agent's x402
 * spending — allowlist, per-call cap, per-day cap — with a receipts ledger,
 * all in the authorization path (no custodial proxy).
 *
 * Dry-run uses the local prototype (lib/yeetful.ts), which can price-peek a
 * 402 challenge without paying. Live mode consumes the PUBLISHED `yeetful`
 * SDK (yeetful/agent) — the productized version of that prototype — so the
 * demo exercises exactly what an integrator installs from npm.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createWalletClient, http } from "viem";
import { base } from "viem/chains";
import { yeetful as yeetfulSdk, type Receipt } from "yeetful/agent";
import { yeetful, type PaidResult } from "../lib/yeetful";
import { Ledger, type SpendGrant } from "../lib/grant";
import { getAccount } from "../lib/wallet";

function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    try {
      for (const line of readFileSync(join(process.cwd(), file), "utf8").split("\n")) {
        const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
        if (m && !line.trimStart().startsWith("#") && !(m[1] in process.env)) {
          process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
        }
      }
    } catch {
      /* no env file */
    }
  }
}

const TRIPADVISOR = "https://tripadvisor.x402.paysponge.com/api/v1/location/search?searchQuery=Lisbon&language=en";
const WOLFRAM = "https://wolframalpha.x402.paysponge.com/v1/result?i=population+of+France"; // NOT on the allowlist

/**
 * Live mode pays through the published SDK. Receipts mirror into the demo's
 * Ledger so the printed audit trail is identical in both modes; the adapter
 * keeps the prototype's PaidResult shape so the demo body doesn't fork.
 */
function sdkPay(grant: SpendGrant, ledger: Ledger, log: (m: string) => void) {
  const wallet = createWalletClient({ account: getAccount(), chain: base, transport: http() });
  let last: Receipt | undefined;
  const pay = yeetfulSdk({
    wallet,
    grant: {
      id: grant.id,
      allow: grant.allow,
      perCallUsd: grant.cap.perCallUsd,
      perDayUsd: grant.cap.perDayUsd,
      expiresAt: grant.expiresAt,
    },
    onReceipt: (r) => {
      last = r;
      ledger.record({ ts: r.ts, grantId: grant.id, host: r.host, amountUsd: r.amountUsd, ok: r.ok, txHash: r.txHash, note: r.note });
    },
    onEvent: log,
  });

  return async (input: string): Promise<PaidResult> => {
    const res = await pay(input);
    const data = await res.json().catch(() => null);
    return {
      status: res.status,
      data,
      amountUsd: last?.ok ? last.amountUsd : 0,
      txHash: last?.txHash,
      remainingTodayUsd: pay.remainingTodayUsd(),
    };
  };
}

async function main() {
  loadEnv();
  const live = process.argv.includes("--live");

  // The grant Yeetful would issue to an agent (here: tight, for a quick demo).
  const grant: SpendGrant = {
    id: "grant_demo_travel",
    allow: ["tripadvisor.x402.paysponge.com", "anthropic.yeetful.com"],
    cap: { perCallUsd: 0.02, perDayUsd: 0.03 }, // 3 × $0.01 calls, then capped
    expiresAt: Date.now() + 60 * 60 * 1000, // 1 hour
  };

  const ledger = new Ledger();
  const log = (m: string) => console.log("  " + m);
  // Dry-run: local prototype (price-peek, no spend). Live: the published SDK.
  const pay = live ? sdkPay(grant, ledger, log) : yeetful(grant, { dryRun: true, ledger, onEvent: log });

  console.log(`\n🔑 Grant ${grant.id}`);
  console.log(`   allow: ${grant.allow.join(", ")}`);
  console.log(`   caps:  $${grant.cap.perCallUsd}/call · $${grant.cap.perDayUsd}/day`);
  console.log(`   mode:  ${live ? "LIVE via the published yeetful SDK (settles on Base)" : "dry-run via the local prototype (no spend)"}\n`);

  const attempt = async (label: string, url: string) => {
    process.stdout.write(`→ ${label}\n`);
    try {
      const r = await pay(url);
      console.log(`  ✅ paid $${r.amountUsd.toFixed(4)}${r.txHash ? ` · tx ${r.txHash.slice(0, 10)}…` : ""} · $${r.remainingTodayUsd.toFixed(2)} left today\n`);
    } catch (e) {
      // GrantError from either implementation (local prototype or SDK).
      if (e instanceof Error && e.name === "GrantError") {
        console.log(`  🚫 BLOCKED [${(e as Error & { code: string }).code}] ${e.message}\n`);
      } else {
        console.log(`  ⚠️ ${e instanceof Error ? e.message : e}\n`);
      }
    }
  };

  // 1) A service not on the allowlist → blocked before any network/payment.
  await attempt("Wolfram Alpha (not allowlisted)", WOLFRAM);

  // 2–4) Allowed service, within budget.
  await attempt("TripAdvisor #1", TRIPADVISOR);
  await attempt("TripAdvisor #2", TRIPADVISOR);
  await attempt("TripAdvisor #3", TRIPADVISOR);

  // 5) Daily cap now exhausted → blocked.
  await attempt("TripAdvisor #4 (over daily cap)", TRIPADVISOR);

  // The audit trail.
  const spent = ledger.spentTodayUsd(grant.id);
  console.log("─".repeat(56));
  console.log(`LEDGER · ${grant.id} · spent today $${spent.toFixed(2)} / $${grant.cap.perDayUsd}\n`);
  for (const e of ledger.all()) {
    const mark = e.ok ? "✓" : "✗";
    console.log(`  ${mark} ${new Date(e.ts).toLocaleTimeString()}  ${e.host.padEnd(38)} $${e.amountUsd.toFixed(4)}  ${e.note ?? ""}`);
  }
  console.log("");
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
