#!/usr/bin/env tsx
/**
 * Generate a fresh burner wallet for the agent.
 *
 *   npm run wallet
 *
 * Prints a new private key + address. Fund the address with a few cents of
 * USDC and a little ETH (gas) on Base, then paste the key into .env.local as
 * PRIVATE_KEY. This key is generated locally and never leaves your machine.
 */
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const key = generatePrivateKey();
const account = privateKeyToAccount(key);

console.log("\nFresh Base wallet for your agent:\n");
console.log(`  PRIVATE_KEY=${key}`);
console.log(`  address    =${account.address}\n`);
console.log("Next:");
console.log("  1. Send a little USDC (~$1) and a few cents of ETH for gas to the address above, on Base.");
console.log("  2. Put the PRIVATE_KEY line in demo/.env.local");
console.log("  3. Run: npm run agent -- \"Lisbon\"\n");
console.log("Heads up: anyone with this key controls the funds. Burner only.\n");
