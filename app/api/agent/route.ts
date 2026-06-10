import { NextResponse } from "next/server";
import { runTravelAgent, type AgentInput } from "@/lib/agent";

// Paid x402 calls + signing need the Node runtime, not edge.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: AgentInput;
  try {
    body = (await req.json()) as AgentInput;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body?.destination?.trim()) {
    return NextResponse.json({ error: "destination is required." }, { status: 400 });
  }

  try {
    const result = await runTravelAgent({
      destination: body.destination,
      category: body.category,
      topN: body.topN,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Agent run failed.";
    // A missing/unfunded wallet is the most common setup error → 400, not 500.
    const status = /PRIVATE_KEY|budget|MAX_PAID_CALLS/.test(message) ? 400 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
