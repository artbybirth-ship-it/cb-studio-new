import { NextResponse } from "next/server";
import { packProjectBundle } from "@/lib/server/cbBundle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Save: the project file (lib/projectFile.ts buildProjectFile) comes in as a JSON file named
// "project"; the .cb ZIP goes back with every character package and media file it uses
// (lib/server/cbBundle.ts). What it uses but this computer doesn't have: X-CB-Missing (JSON).
// Django: backend/projects/project_files.py.
export async function POST(request: Request) {
  try {
    const form = await request.formData();
    const part = form.get("project");
    if (!part || typeof part === "string") return NextResponse.json({ detail: "project is required" }, { status: 400 });
    let projectFile: Record<string, unknown>;
    try { projectFile = JSON.parse(await part.text()); } catch { return NextResponse.json({ detail: "The project could not be read." }, { status: 400 }); }
    const { zip, missing } = await packProjectBundle(projectFile);
    return new NextResponse(new Uint8Array(zip), {
      headers: {
        "Content-Type": "application/x-cb-studio",
        "Content-Length": String(zip.length),
        "X-CB-Missing": encodeURIComponent(JSON.stringify(missing)),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json({ detail: error instanceof Error ? error.message : "Could not pack the project" }, { status: 400 });
  }
}
