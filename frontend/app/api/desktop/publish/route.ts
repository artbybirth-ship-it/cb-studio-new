/**
 * Desktop app releases, the Next.js twin of backend/projects/desktop_releases.py (keep the two the same).
 *
 * POST /api/desktop/publish (tools/desktop/release.cjs): one file at a time, `channel` ("main" or "legacy") and `file`, with the header
 * X-Release-Token. The token is the text of backend/desktop-release-token (a file kept on the server only, never in git, never served;
 * CB_RELEASE_TOKEN_FILE may point elsewhere); without that file nothing can be published. Files are kept in the local media folder under
 * desktop/<channel>/ and served from /media/desktop/ (app/media/[...path]), where the download page (app/download) and installed apps
 * (electron/updater.cjs) read them. latest.json is sent last, so an app never sees a version whose files are not there yet; when it
 * arrives, files of versions older than the last two are removed.
 *
 * The files are signed on the computer that builds them (latest.json.sig, Ed25519): this server only stores them.
 */
import { createWriteStream, promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { NextResponse } from "next/server";
import { localMediaRoot } from "@/lib/server/localStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CHANNELS = new Set(["main", "legacy"]);
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/;
const VERSION_IN_NAME = /-(\d+\.\d+\.\d+)-/;

/** The server's release token: CB_RELEASE_TOKEN_FILE, else backend/desktop-release-token beside the frontend folder. */
async function releaseToken(): Promise<string> {
  const candidates = [
    process.env.CB_RELEASE_TOKEN_FILE?.trim(),
    path.resolve(process.cwd(), "..", "backend", "desktop-release-token"),
    path.resolve(process.cwd(), "backend", "desktop-release-token"),
  ].filter(Boolean) as string[];
  for (const file of candidates) {
    const text = await fs.readFile(file, "utf8").then((t) => t.trim()).catch(() => "");
    if (text) return text;
  }
  return "";
}

const sameToken = (expected: string, given: string) => {
  const a = Buffer.from(expected), b = Buffer.from(given);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const versionKey = (v: string) => v.split(".").map(Number);
const newerFirst = (a: string, b: string) => {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return y[i] - x[i];
  return 0;
};

/** Keeps the files of the newest two versions (the one just published and the one before). */
async function prune(folder: string, manifest: string) {
  let current = "";
  try { current = String(JSON.parse(await fs.readFile(manifest, "utf8")).version || ""); } catch { return; }
  if (!current) return;
  const names = await fs.readdir(folder);
  const versions = [...new Set(names.map((n) => VERSION_IN_NAME.exec(n)?.[1]).filter(Boolean) as string[])].sort(newerFirst);
  const keep = new Set([...versions.slice(0, 2), current]);
  await Promise.all(names.map(async (n) => {
    const v = VERSION_IN_NAME.exec(n)?.[1];
    if (v && !keep.has(v)) await fs.unlink(path.join(folder, n)).catch(() => undefined);
  }));
}

export async function POST(request: Request) {
  const expected = await releaseToken();
  const given = request.headers.get("x-release-token") || "";
  if (!expected || !sameToken(expected, given)) return NextResponse.json({ error: "not allowed" }, { status: 403 });
  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: "a form with channel and file is needed" }, { status: 400 }); }
  const channel = String(form.get("channel") || "");
  const upload = form.get("file");
  const name = upload instanceof File ? upload.name : "";
  if (!CHANNELS.has(channel) || !(upload instanceof File) || !SAFE_NAME.test(name)) {
    return NextResponse.json({ error: "channel (main / legacy) and a file with a plain name are needed" }, { status: 400 });
  }
  const folder = path.join(localMediaRoot(), "desktop", channel);
  await fs.mkdir(folder, { recursive: true });
  const target = path.join(folder, name);
  // Written beside it first, then put in place at once: an app never reads a half-written file.
  const temporary = path.join(folder, `.upload-${crypto.randomBytes(6).toString("hex")}`);
  try {
    await pipeline(Readable.fromWeb(upload.stream() as import("stream/web").ReadableStream), createWriteStream(temporary, { mode: 0o644 }));
    await fs.rename(temporary, target);
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
  if (name === "latest.json") await prune(folder, target);
  const { size } = await fs.stat(target);
  return NextResponse.json({ ok: true, channel, name, size });
}
