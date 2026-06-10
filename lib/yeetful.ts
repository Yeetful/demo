// ─────────────────────────────────────────────────────────────────────────
//  yeetful() — the control-plane wrapper an agent installs.
//
//  It returns a `fetch`-like `pay()` that, before any x402 payment is signed,
//  enforces the grant (expiry → allowlist → per-call cap → per-day cap) and
//  records every decision to the ledger. The actual payment is delegated to a
//  pluggable signer:
//
//    • prototype: the env burner account (local key)
//    • production: a Coinbase Spend Permission / session key scoped to the grant
//
//  Either way Yeetful sits in the AUTHORIZATION path, never the custody path —
//  funds move from the user's wallet straight to the seller.
// ─────────────────────────────────────────────────────────────────────────

import type { PrivateKeyAccount } from "viem/accounts";
import { getAccount } from "./wallet";
import { payAndFetch, decodeSettlement, failureReason } from "./x402";
import { SpendGrant, GrantError, Ledger, hostAllowed } from "./grant";

export interface YeetfulOptions {
  /** Signer that pays. Defaults to the env burner. Swap for a session key. */
  signer?: PrivateKeyAccount;
  ledger?: Ledger;
  /** Enforce + ledger but DON'T settle on-chain. Default true (spends nothing). */
  dryRun?: boolean;
  onEvent?: (msg: string) => void;
}

export interface PaidResult {
  status: number;
  data: unknown;
  amountUsd: number;
  txHash?: string;
  remainingTodayUsd: number;
}

/** Read the x402 price (USD) from a 402 challenge WITHOUT paying. USDC = 6 dp. */
async function peekPriceUsd(input: string, init?: RequestInit): Promise<number> {
  const res = await fetch(input, init);
  if (res.status !== 402) {
    await res.arrayBuffer().catch(() => {});
    return 0;
  }
  let amount: string | undefined;
  try {
    const body = (await res.clone().json()) as {
      accepts?: { amount?: string; maxAmountRequired?: string }[];
    };
    amount = body?.accepts?.[0]?.amount ?? body?.accepts?.[0]?.maxAmountRequired;
  } catch {
    /* v2 may carry the challenge only in the PAYMENT-REQUIRED header */
  }
  if (!amount) {
    const header = res.headers.get("payment-required");
    if (header) {
      try {
        const c = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as {
          accepts?: { amount?: string }[];
        };
        amount = c?.accepts?.[0]?.amount;
      } catch {
        /* unparseable */
      }
    }
  }
  return amount ? Number(amount) / 1e6 : 0;
}

export function yeetful(grant: SpendGrant, opts: YeetfulOptions = {}) {
  const ledger = opts.ledger ?? new Ledger();
  const dryRun = opts.dryRun ?? true;
  const log = opts.onEvent ?? (() => {});

  return async function pay(input: string, init?: RequestInit): Promise<PaidResult> {
    const host = new URL(input).host;

    const deny = (code: GrantError["code"], msg: string): never => {
      ledger.record({ ts: Date.now(), grantId: grant.id, host, amountUsd: 0, ok: false, note: code });
      throw new GrantError(code, msg);
    };

    // ── Policy checks (the authorization gate) ──────────────────────────────
    if (Date.now() > grant.expiresAt) deny("EXPIRED", `Grant ${grant.id} has expired.`);
    if (!hostAllowed(host, grant.allow)) deny("NOT_ALLOWED", `${host} is not in this grant's allowlist.`);

    const price = await peekPriceUsd(input, init);
    if (price > grant.cap.perCallUsd) {
      deny("OVER_PER_CALL", `$${price.toFixed(4)} exceeds the per-call cap of $${grant.cap.perCallUsd}.`);
    }
    const spent = ledger.spentTodayUsd(grant.id);
    if (spent + price > grant.cap.perDayUsd) {
      deny(
        "BUDGET_EXCEEDED",
        `$${(spent + price).toFixed(2)} would exceed the daily cap of $${grant.cap.perDayUsd} (already spent $${spent.toFixed(2)}).`,
      );
    }

    log(`✓ authorized ${host} · $${price.toFixed(4)} · today $${spent.toFixed(2)}/$${grant.cap.perDayUsd}`);

    // ── Dry-run: prove the policy + ledger without spending ─────────────────
    if (dryRun) {
      ledger.record({ ts: Date.now(), grantId: grant.id, host, amountUsd: price, ok: true, note: "dry-run" });
      return { status: 200, data: { dryRun: true }, amountUsd: price, remainingTodayUsd: grant.cap.perDayUsd - spent - price };
    }

    // ── Live: delegate the signature to the scoped signer ───────────────────
    const account: PrivateKeyAccount = opts.signer ?? getAccount();
    const res = await payAndFetch(account, input, init);
    if (!res.ok) {
      const reason = await failureReason(res);
      ledger.record({ ts: Date.now(), grantId: grant.id, host, amountUsd: 0, ok: false, note: reason });
      throw new Error(`Payment failed for ${host}: ${reason}`);
    }
    const txHash = decodeSettlement(res)?.transaction;
    const data = await res.json().catch(() => null);
    ledger.record({ ts: Date.now(), grantId: grant.id, host, amountUsd: price, ok: true, txHash, note: "settled" });
    return { status: res.status, data, amountUsd: price, txHash, remainingTodayUsd: grant.cap.perDayUsd - spent - price };
  };
}
