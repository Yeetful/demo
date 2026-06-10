import { getPaidFetch } from "./wallet";
import { decodeSettlement, failureReason } from "./x402";
import type { PaymentReceipt } from "./tripadvisor";

/**
 * Paid client for Yeetful's Anthropic inference MCP.
 *
 * Endpoint: https://anthropic.yeetful.com/api/mcp/mcp  (MCP Streamable HTTP)
 * Gating:   x402, $0.01 USDC per call on Base.
 * Tools:    ask_claude(prompt), claude_chat(messages) — Claude Haiku 4.5,
 *           capped at 256 output tokens per call.
 *
 * We speak raw MCP JSON-RPC `tools/call` so the whole thing is one paid POST.
 */

const MCP_URL =
  process.env.ANTHROPIC_MCP_URL ?? "https://anthropic.yeetful.com/api/mcp/mcp";

interface JsonRpcResult {
  result?: {
    content?: Array<{ type: string; text?: string }>;
    isError?: boolean;
  };
  error?: { code: number; message: string };
}

/** Streamable HTTP responses may be application/json OR an SSE stream. */
function parseMcpBody(contentType: string, raw: string): JsonRpcResult {
  if (contentType.includes("text/event-stream")) {
    // Concatenate every `data:` line, then parse the last JSON object.
    const data = raw
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .join("");
    return JSON.parse(data) as JsonRpcResult;
  }
  return JSON.parse(raw) as JsonRpcResult;
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ text: string; receipt: PaymentReceipt }> {
  const res = await getPaidFetch()(MCP_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      // MCP Streamable HTTP requires advertising both response types.
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  if (!res.ok) {
    throw new Error(`Yeetful MCP ${name} failed: ${await failureReason(res)}`);
  }

  const receipt: PaymentReceipt = { endpoint: "anthropic.yeetful.com" };
  const decoded = decodeSettlement(res);
  if (decoded) {
    receipt.txHash = decoded.transaction;
    receipt.network = decoded.network;
    receipt.payer = decoded.payer;
  }

  const parsed = parseMcpBody(res.headers.get("content-type") ?? "", await res.text());
  if (parsed.error) throw new Error(`Yeetful MCP error: ${parsed.error.message}`);
  if (parsed.result?.isError) {
    throw new Error(`Claude tool reported an error: ${JSON.stringify(parsed.result)}`);
  }

  const text =
    parsed.result?.content
      ?.filter((c) => c.type === "text")
      .map((c) => c.text ?? "")
      .join("\n")
      .trim() ?? "";

  if (!text) throw new Error("Yeetful MCP returned an empty completion.");
  return { text, receipt };
}

/** Single-prompt completion via the `ask_claude` tool. */
export function askClaude(prompt: string) {
  return callTool("ask_claude", { prompt });
}

/** Multi-turn completion via the `claude_chat` tool. */
export function claudeChat(messages: Array<{ role: "user" | "assistant"; content: string }>) {
  return callTool("claude_chat", { messages });
}
