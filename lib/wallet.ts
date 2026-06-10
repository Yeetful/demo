import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { payAndFetch } from "./x402";

/**
 * The agent's wallet, loaded once from PRIVATE_KEY. It signs every x402
 * payment — for both TripAdvisor data and Yeetful's Anthropic inference.
 */

let cachedAccount: PrivateKeyAccount | null = null;

export function getAccount(): PrivateKeyAccount {
  if (cachedAccount) return cachedAccount;

  const key = process.env.PRIVATE_KEY?.trim();
  if (!key || key === "0xYOUR_PRIVATE_KEY_HERE") {
    throw new Error(
      "PRIVATE_KEY is not set. Copy .env.example to .env.local and add a funded " +
        "Base burner wallet, or run `npm run wallet` to generate one.",
    );
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error("PRIVATE_KEY must be a 0x-prefixed 32-byte hex string.");
  }

  cachedAccount = privateKeyToAccount(key as `0x${string}`);
  return cachedAccount;
}

/**
 * A `fetch` that automatically answers x402 `402 Payment Required` challenges
 * (both protocol v1 and v2): it signs an EIP-3009 transfer for the challenge
 * and retries with an `X-PAYMENT` header. Works against any x402-gated USDC
 * endpoint on Base.
 */
export function getPaidFetch() {
  const account = getAccount();
  return (input: string, init?: RequestInit) => payAndFetch(account, input, init);
}
