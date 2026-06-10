#!/usr/bin/env tsx
/**
 * Run the travel agent from the terminal.
 *
 *   npm run agent -- "Lisbon"
 *   npm run agent -- "Tokyo" --category restaurants --top 3
 *
 * Loads .env.local, then pays TripAdvisor + Yeetful's Claude over x402 and
 * prints the briefing plus on-chain payment receipts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runTravelAgent } from "../lib/agent";

// Minimal .env.local loader (no extra dependency).
function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    try {
      const txt = readFileSync(join(process.cwd(), file), "utf8");
      for (const line of txt.split("\n")) {
        const m = line.match(/^\s*([\w.]+)\s*=\s*(.*)\s*$/);
        if (m && !line.trimStart().startsWith("#") && !(m[1] in process.env)) {
          process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
        }
      }
    } catch {
      /* file may not exist; that's fine */
    }
  }
}

function parseArgs(argv: string[]) {
  const positional: string[] = [];
  let category: "hotels" | "attractions" | "restaurants" | undefined;
  let topN: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--category") category = argv[++i] as typeof category;
    else if (a === "--top") topN = Number(argv[++i]);
    else positional.push(a);
  }
  return { destination: positional.join(" "), category, topN };
}

async function main() {
  loadEnv();

  const { destination, category, topN } = parseArgs(process.argv.slice(2));
  if (!destination) {
    console.error('Usage: npm run agent -- "<destination>" [--category hotels|attractions|restaurants] [--top N]');
    process.exit(1);
  }

  console.log(`\n🧭 yeetful travel agent → ${destination}\n`);

  const result = await runTravelAgent(
    { destination, category, topN },
    (msg) => console.log(`  · ${msg}`),
  );

  console.log("\n" + "─".repeat(60));
  console.log("BRIEFING\n");
  console.log(result.briefing);
  console.log("\n" + "─".repeat(60));
  console.log("PLACES\n");
  for (const p of result.places) {
    console.log(`  • ${p.name}${p.rating ? `  (${p.rating}★, ${p.num_reviews ?? "?"} reviews)` : ""}`);
    if (p.ranking) console.log(`      ${p.ranking}`);
  }
  console.log("\n" + "─".repeat(60));
  console.log(`PAID  ${result.paidCalls} x402 calls · ~$${result.estimatedSpendUsd} USDC on Base\n`);
  for (const r of result.receipts) {
    const tx = r.txHash ? ` tx ${r.txHash}` : "";
    console.log(`  ✓ ${r.endpoint}${tx}`);
  }
  console.log("");
}

main().catch((err) => {
  console.error(`\n✗ ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
