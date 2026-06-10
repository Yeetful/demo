// ─────────────────────────────────────────────────────────────────────────
//  Spend grant — the policy primitive behind the "agent expense account."
//
//  A grant is a SCOPED authorization: which services may be paid, a per-call
//  and per-day cap, and an expiry. It is the thing Yeetful issues to an agent.
//
//  Crucially this is policy, not custody. In this prototype the grant gates a
//  local signer (the env burner). In production the same grant maps to an
//  on-chain Coinbase Smart Wallet **Spend Permission** / ERC-4337 session key —
//  so the cap is enforced by the user's own wallet contract and Yeetful never
//  holds or moves the funds.
// ─────────────────────────────────────────────────────────────────────────

import { existsSync, readFileSync, writeFileSync } from "node:fs";

export interface SpendGrant {
  id: string;
  /** Exact hostnames this grant may pay (e.g. "tripadvisor.x402.paysponge.com"). */
  allow: string[];
  cap: { perCallUsd: number; perDayUsd: number };
  /** Unix ms — after this the grant is dead. */
  expiresAt: number;
}

export type GrantViolation = "EXPIRED" | "NOT_ALLOWED" | "OVER_PER_CALL" | "BUDGET_EXCEEDED";

export class GrantError extends Error {
  constructor(public code: GrantViolation, message: string) {
    super(message);
    this.name = "GrantError";
  }
}

export interface LedgerEntry {
  ts: number;
  grantId: string;
  host: string;
  amountUsd: number;
  ok: boolean;
  txHash?: string;
  note?: string; // "settled" | "dry-run" | a GrantViolation code
}

/** Exact host match (extend with wildcard support when you need it). */
export function hostAllowed(host: string, allow: string[]): boolean {
  return allow.includes(host);
}

/**
 * Append-only ledger of every authorization decision — the audit trail + the
 * data behind budgets and service reputation. In-memory, optionally persisted.
 */
export class Ledger {
  private entries: LedgerEntry[] = [];
  constructor(private file?: string) {
    if (file && existsSync(file)) {
      try {
        this.entries = JSON.parse(readFileSync(file, "utf8"));
      } catch {
        /* start fresh on a corrupt file */
      }
    }
  }

  record(e: LedgerEntry): void {
    this.entries.push(e);
    if (this.file) writeFileSync(this.file, JSON.stringify(this.entries, null, 2));
  }

  /** USD successfully spent under a grant since local midnight. */
  spentTodayUsd(grantId: string): number {
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    return this.entries
      .filter((e) => e.grantId === grantId && e.ok && e.ts >= midnight.getTime())
      .reduce((sum, e) => sum + e.amountUsd, 0);
  }

  all(): LedgerEntry[] {
    return [...this.entries];
  }
}
