import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";
import { BACKUPS_DIR, movedPath } from "@/lib/server/characterRig";
import { localMediaRoot } from "@/lib/server/localStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".apng": "image/apng",
  ".ai": "application/postscript",
  ".eps": "application/postscript",
};

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const params = await context.params;
  const parts = Array.isArray(params.path) ? params.path : [];
  if (!parts.length || parts.some((part) => !part || part === "." || part === ".." || part.includes("/") || part.includes("\\"))) {
    return NextResponse.json({ detail: "invalid media path" }, { status: 400 });
  }
  const root = path.resolve(localMediaRoot());
  const target = path.resolve(root, ...parts);
  // Auto rig's backups are not served.
  if (parts.includes(BACKUPS_DIR)) return NextResponse.json({ detail: "media not found" }, { status: 404 });
  if (!target.startsWith(`${root}${path.sep}`)) return NextResponse.json({ detail: "invalid media path" }, { status: 400 });
  try {
    const file = await fs.stat(target).then(() => target).catch(async (error: NodeJS.ErrnoException) => {
      // A character file at its address from before Auto rig renamed its folder.
      const now = error.code === "ENOENT" && parts[0] === "character_libraries" && parts.length > 2 ? await movedPath(path.join(root, parts[0], parts[1]), parts.slice(2).join("/")) : null;
      const moved = now ? path.resolve(root, parts[0], parts[1], now) : "";
      if (!moved.startsWith(`${root}${path.sep}`)) throw error;
      return moved;
    });
    const stat = await fs.stat(file);
    if (!stat.isFile()) return NextResponse.json({ detail: "media not found" }, { status: 404 });
    // Its date, as Django's media serving gives it (backend/autodraft_backend/urls.py): the browser asks again only "has it changed?", and a
    // character file read before is used again without reading it (lib/native/loadDoc matches kept documents by size and date).
    const modified = new Date(Math.floor(stat.mtimeMs / 1000) * 1000);
    const since = Date.parse(request.headers.get("if-modified-since") || "");
    const contentType = MIME[path.extname(target).toLowerCase()] || "application/octet-stream";
    const headers = {
      "Content-Type": contentType,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Last-Modified": modified.toUTCString(),
    };
    if (Number.isFinite(since) && modified.getTime() <= since) return new Response(null, { status: 304, headers });
    const data = await fs.readFile(file);
    return new Response(new Uint8Array(data), { status: 200, headers: { ...headers, "Content-Length": String(data.byteLength) } });
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException)?.code;
    return NextResponse.json({ detail: code === "ENOENT" ? "media not found" : "could not read media" }, { status: code === "ENOENT" ? 404 : 500 });
  }
}
