/**
 * Finds what a placed character is made of, from the player page it already points at: the pose's
 * published class (SYMBOL), the .fla beside its script, the pose's library name (from the
 * character's cb-fla-timeline index) and the frame rate the player runs at. Nothing about the
 * character has to be passed in, so the scene editor and the render page resolve it the same way.
 */
/**
 * `width` / `height`: the player's stage size (its data-width / data-height), the units the part tools' offsets are in.
 * `stage`: the character is its Animate export's own page (one character, not split into poses), which shows the whole stage: the pose
 * is the stage's timeline ("Scene 1"), drawn as that page draws it (lib/native/character stagePose).
 */
export type PoseSource = { flaUrl: string; js: string; item: string; fps: number; width?: number; height?: number; stage?: boolean;
  /** The names the file's symbols go by as poses, from the character's timeline index: [symbol, name]. */
  names?: Array<[string, string]> };

/** The index's name as the .fla spells it: Animate writes a space at the end of a symbol's name as "&#032". */
export const libraryName = (name: string) => name.replace(/ +$/, (spaces) => "&#032".repeat(spaces.length));
const namesIn = (symbols: Record<string, { name: string }> | undefined) => Object.entries(symbols || {}).map(([js, one]): [string, string] => [libraryName(one.name), js]);
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * A character uploaded as its own Animate export (the page Animate published, with the bridge the importer adds): the .fla beside its
 * script, and the stage's class and name from the character's cb-fla-timeline index, which the importer keeps in the package's folder
 * or one above the page.
 */
async function resolveWholeStage(assetUrl: string, html: string, script: string, fps: number): Promise<PoseSource | null> {
  if (!/data-cb-bridge/.test(html)) return null;
  const width = Number(html.match(/data-width="(\d+)"/)?.[1]) || 0, height = Number(html.match(/data-height="(\d+)"/)?.[1]) || 0;
  if (!width || !height) return null;
  const page = new URL(assetUrl, location.origin);
  const scriptUrl = new URL(script, page);
  if (scriptUrl.origin !== page.origin) return null;
  const flaUrl = scriptUrl.pathname.replace(/\.js$/i, ".fla");
  let fileBase = "";
  try { fileBase = decodeURIComponent(scriptUrl.pathname.split("/").pop() || "").replace(/\.js$/i, ""); } catch { return null; }
  if (!fileBase) return null;
  // From the page's folder up to the package's (at most four folders up, never above /media/).
  const folders = page.pathname.split("/").slice(0, -1);
  let index: { stage?: string; symbols?: Record<string, { name: string }> } | null = null;
  for (let up = 0; up < 5 && folders.length > 2 && !index; up += 1, folders.pop()) {
    const response = await fetch(`${folders.join("/")}/cb-fla-timeline/${slug(fileBase)}/index.json`).catch(() => null);
    if (response?.ok) index = await response.json().catch(() => null);
  }
  const js = index?.stage, named = js ? index?.symbols?.[js]?.name : undefined, item = named ? libraryName(named) : undefined;
  if (!js || !item) return null;
  try { if (!(await fetch(flaUrl, { method: "HEAD" })).ok) return null; } catch { return null; }
  return { flaUrl, js, item, fps, width, height, stage: true, names: namesIn(index?.symbols) };
}

const cache = new Map<string, Promise<PoseSource | null>>();

async function resolve(assetUrl: string): Promise<PoseSource | null> {
  const page = await fetch(assetUrl);
  if (!page.ok) return null;
  const html = await page.text();
  const js = html.match(/SYMBOL="([^"]+)"/)?.[1];
  const script = [...html.matchAll(/<script[^>]+src="([^"]+\.js)(?:\?[^"]*)?"/gi)].map((m) => m[1]).find((src) => !/\/vendor\/|cb-animate-bridge/.test(src));
  const fps = Number(html.match(/data-fps="([\d.]+)"/)?.[1]) || 30;
  const where = assetUrl.match(/^(.*?\/)cb-isolated-symbols\/([^/]+)\//);
  if (!script) return null;
  if (!js && !where) return resolveWholeStage(assetUrl, html, script, fps);
  if (!js || !where) return null;
  const flaUrl = script.replace(/\.js$/i, ".fla");
  // The timeline index is kept under the pose folder's name; some uploads keep it under the export file's own name instead
  // ("Murali Character_HTML5 Canvas.js" → cb-fla-timeline/murali-character-html5-canvas/).
  const fileBase = (() => { try { return decodeURIComponent(script.split("/").pop() || "").replace(/\.js$/i, ""); } catch { return ""; } })();
  let index = await fetch(`${where[1]}cb-fla-timeline/${where[2]}/index.json`);
  if (!index.ok && fileBase && slug(fileBase) !== where[2]) index = await fetch(`${where[1]}cb-fla-timeline/${slug(fileBase)}/index.json`);
  if (!index.ok) return null;
  const { symbols } = (await index.json()) as { symbols?: Record<string, { name: string }> }, named = symbols?.[js]?.name;
  if (!named) return null;
  const item = libraryName(named);
  // The .fla has to be there to draw from.
  try { if (!(await fetch(flaUrl, { method: "HEAD" })).ok) return null; } catch { return null; }
  const width = Number(html.match(/data-width="(\d+)"/)?.[1]) || undefined, height = Number(html.match(/data-height="(\d+)"/)?.[1]) || undefined;
  return { flaUrl, js, item, fps, width, height, names: namesIn(symbols) };
}

export function resolvePoseSource(assetUrl: string): Promise<PoseSource | null> {
  let found = cache.get(assetUrl.split("?")[0]);
  if (!found) {
    found = resolve(assetUrl.split("?")[0]).catch(() => null);
    cache.set(assetUrl.split("?")[0], found);
  }
  return found;
}
