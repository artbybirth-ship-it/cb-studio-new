import { NextResponse } from "next/server";
import { unpackProjectBundle } from "@/lib/server/cbBundle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Open: a .cb file comes in as "file". Its characters and media files that this computer lacks
// are put in place (lib/server/cbBundle.ts); the project file comes back for the editor to make
// a project from, with what is still missing. Django: backend/projects/project_files.py.
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const part = form.get("file");
    if (!part || typeof part === "string") return NextResponse.json({ detail: "file is required" }, { status: 400 });
    return NextResponse.json(await unpackProjectBundle(Buffer.from(await part.arrayBuffer())));
  } catch (error) {
    return NextResponse.json({ detail: error instanceof Error ? error.message : "Could not open the project file" }, { status: 400 });
  }
}
