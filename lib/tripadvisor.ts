import { getPaidFetch } from "./wallet";
import { decodeSettlement, failureReason } from "./x402";

/**
 * Paid TripAdvisor Content API client.
 *
 * Endpoint: https://tripadvisor.x402.paysponge.com/api/v1/...
 * Gating:   x402, $0.01 USDC per call on Base. The paid fetch handles the
 *           402 challenge and payment transparently.
 */

const BASE_URL =
  process.env.TRIPADVISOR_BASE_URL ?? "https://tripadvisor.x402.paysponge.com";

export interface PaymentReceipt {
  endpoint: string;
  network?: string;
  txHash?: string;
  payer?: string;
}

export interface TripAdvisorLocation {
  location_id: string;
  name: string;
  address_obj?: {
    street1?: string;
    city?: string;
    country?: string;
    address_string?: string;
  };
}

export interface LocationDetails {
  location_id: string;
  name: string;
  description?: string;
  web_url?: string;
  rating?: string;
  num_reviews?: string;
  ranking_data?: { ranking_string?: string };
  address_obj?: { address_string?: string };
  category?: { name?: string };
  price_level?: string;
  hours?: { weekday_text?: string[] };
}

export interface LocationReview {
  title?: string;
  text?: string;
  rating?: number;
  published_date?: string;
  trip_type?: string;
}

/** One paid GET, returning parsed JSON plus a receipt for the settled payment. */
async function paidGet<T>(
  path: string,
  params: Record<string, string>,
): Promise<{ data: T; receipt: PaymentReceipt }> {
  const url = new URL(path, BASE_URL);
  for (const [k, v] of Object.entries(params)) {
    if (v != null && v !== "") url.searchParams.set(k, v);
  }

  const res = await getPaidFetch()(url.toString(), {
    method: "GET",
    headers: { accept: "application/json" },
  });

  if (!res.ok) {
    throw new Error(`TripAdvisor ${path} failed: ${await failureReason(res)}`);
  }

  const receipt: PaymentReceipt = { endpoint: url.pathname };
  const decoded = decodeSettlement(res);
  if (decoded) {
    receipt.txHash = decoded.transaction;
    receipt.network = decoded.network;
    receipt.payer = decoded.payer;
  }

  return { data: (await res.json()) as T, receipt };
}

/** Search locations by free-text query (e.g. "best restaurants in Lisbon"). */
export function searchLocations(
  searchQuery: string,
  opts: { category?: "hotels" | "attractions" | "restaurants" | "geos"; language?: string } = {},
) {
  return paidGet<{ data: TripAdvisorLocation[] }>("/api/v1/location/search", {
    searchQuery,
    category: opts.category ?? "",
    language: opts.language ?? "en",
  });
}

/** Rich details for a single location id. */
export function getLocationDetails(locationId: string, language = "en") {
  return paidGet<LocationDetails>(`/api/v1/location/${locationId}/details`, {
    language,
  });
}

/** Recent traveler reviews for a location. */
export function getLocationReviews(locationId: string, language = "en") {
  return paidGet<{ data: LocationReview[] }>(
    `/api/v1/location/${locationId}/reviews`,
    { language },
  );
}
