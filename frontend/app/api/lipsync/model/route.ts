import { NextResponse } from "next/server";
import { fetchModel, haveModel, MODEL_SIZE, modelStream } from "@/lib/server/speechModel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Auto Lip Sync's speech model: the file when it is here; 202 { done, total } while it is fetched (ask again); 502 { error }.
 *  ?have=1 (another CB Studio asks): 404 instead of fetching it. */
export async function GET(request: Request) {
  if (await haveModel()) return new Response(modelStream(), { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(MODEL_SIZE), "Cache-Control": "no-store" } });
  if (new URL(request.url).searchParams.get("have")) return NextResponse.json({ error: "Not here" }, { status: 404 });
  const state = fetchModel();
  return NextResponse.json(state, { status: "error" in state ? 502 : 202, headers: { "Cache-Control": "no-store" } });
}
