import {
  searchLocations,
  getLocationDetails,
  type PaymentReceipt,
  type LocationDetails,
} from "./tripadvisor";
import { askClaude } from "./claude";

/**
 * The travel agent.
 *
 * 1. Pays TripAdvisor to find the top spots for a destination.
 * 2. Pays TripAdvisor again for details on each spot.
 * 3. Pays Yeetful's Claude to turn the raw data into a travel briefing.
 *
 * Every paid call is metered against MAX_PAID_CALLS so a single run can't
 * drain the wallet.
 */

export interface AgentInput {
  destination: string;
  category?: "hotels" | "attractions" | "restaurants";
  /** How many places to research in depth (1 search + N detail calls). */
  topN?: number;
}

export interface AgentResult {
  destination: string;
  briefing: string;
  places: Array<Pick<LocationDetails, "name" | "rating" | "num_reviews"> & { ranking?: string }>;
  receipts: PaymentReceipt[];
  paidCalls: number;
  estimatedSpendUsd: number;
}

const PRICE_PER_CALL_USD = 0.01;

function maxPaidCalls(): number {
  const n = Number(process.env.MAX_PAID_CALLS ?? 8);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 8;
}

type Log = (msg: string) => void;

export async function runTravelAgent(
  input: AgentInput,
  log: Log = () => {},
): Promise<AgentResult> {
  const destination = input.destination.trim();
  if (!destination) throw new Error("destination is required");

  const topN = Math.max(1, Math.min(input.topN ?? 3, 5));
  const budget = maxPaidCalls();

  // Plan: 1 search + topN details + 1 Claude synthesis.
  const plannedCalls = 1 + topN + 1;
  if (plannedCalls > budget) {
    throw new Error(
      `This run needs ${plannedCalls} paid calls but MAX_PAID_CALLS is ${budget}. ` +
        `Lower topN or raise MAX_PAID_CALLS.`,
    );
  }

  const receipts: PaymentReceipt[] = [];
  let paidCalls = 0;
  const spend = () => {
    paidCalls += 1;
    if (paidCalls > budget) throw new Error(`Paid-call budget (${budget}) exhausted.`);
  };

  // 1) Search.
  log(`Paying TripAdvisor to search "${destination}"…`);
  spend();
  const search = await searchLocations(destination, { category: input.category });
  receipts.push(search.receipt);
  const hits = search.data.data ?? [];
  if (hits.length === 0) {
    throw new Error(`TripAdvisor found nothing for "${destination}".`);
  }
  log(`Found ${hits.length} places. Pulling details on the top ${topN}.`);

  // 2) Details for the top N.
  const detailed: LocationDetails[] = [];
  for (const hit of hits.slice(0, topN)) {
    log(`Paying TripAdvisor for details on "${hit.name}"…`);
    spend();
    const det = await getLocationDetails(hit.location_id);
    receipts.push(det.receipt);
    detailed.push(det.data);
  }

  // 3) Synthesize with Claude (Haiku, 256-token cap → ask for something tight).
  log("Paying Yeetful's Claude to write the briefing…");
  spend();
  const prompt = buildPrompt(destination, detailed);
  const claude = await askClaude(prompt);
  receipts.push(claude.receipt);

  return {
    destination,
    briefing: claude.text,
    places: detailed.map((d) => ({
      name: d.name,
      rating: d.rating,
      num_reviews: d.num_reviews,
      ranking: d.ranking_data?.ranking_string,
    })),
    receipts,
    paidCalls,
    estimatedSpendUsd: Number((paidCalls * PRICE_PER_CALL_USD).toFixed(2)),
  };
}

function buildPrompt(destination: string, places: LocationDetails[]): string {
  const facts = places
    .map((p, i) => {
      const bits = [
        `${i + 1}. ${p.name}`,
        p.category?.name && `type: ${p.category.name}`,
        p.rating && `rating: ${p.rating}/5 (${p.num_reviews ?? "?"} reviews)`,
        p.ranking_data?.ranking_string && p.ranking_data.ranking_string,
        p.address_obj?.address_string && `at ${p.address_obj.address_string}`,
        p.description && `— ${p.description.slice(0, 220)}`,
      ].filter(Boolean);
      return bits.join(" | ");
    })
    .join("\n");

  return [
    `You are a sharp local travel guide. Using ONLY the TripAdvisor data below,`,
    `write a tight briefing for a trip to ${destination}.`,
    `Be specific and useful; no filler. Keep it under 200 words.`,
    ``,
    `DATA:`,
    facts,
  ].join("\n");
}
