import { NextResponse } from "next/server";
import { addToMemory, readMemory } from "@/lib/server/memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** What CB Studio remembers (lib/server/memory): the spelling dictionary's added words and the names given to parts. Same answers as the
 *  Django /assets/memory. */
export async function GET() {
  return NextResponse.json(await readMemory());
}

/** { word } adds a word to the dictionary; { names: [...] } remembers names given to parts. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Send JSON" }, { status: 400 });
  const result = await addToMemory(body as { word?: unknown; names?: unknown; mouth?: unknown; smart?: unknown });
  return "error" in result ? NextResponse.json(result, { status: 400 }) : NextResponse.json(result);
}
