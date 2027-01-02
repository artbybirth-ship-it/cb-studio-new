/** How a pose walks: its planted foot is followed over one pass of the pose, so a character can be moved as fast as its feet go and does not slide. */
import { createNativeCharacter } from "@/lib/native/character";
import { exportFitOf } from "@/lib/native/exportFit";
import { loadNativeDoc } from "@/lib/native/loadDoc";
import { resolvePoseSource } from "@/lib/native/resolve";
import type { Walk } from "./setup";

/** Row by row ink of one drawing: `ink[y * width + x]`. */
export type Inked = { width: number; height: number; ink: Uint8Array };
export type { Walk } from "./setup";

/** Pure part: from the drawings of one pass (`ms` apart), or null when its feet do not walk. */
export function walkOf(drawn: Inked[], ms: number): Walk | null {
  const feet = drawn.map(({ width, height, ink }) => {
    let top = height, low = -1;
    for (let i = 0; i < ink.length; i += 1) if (ink[i]) { const y = Math.floor(i / width); if (y < top) top = y; low = y; }
    if (low < 0) return null;
    // The lowest foot is the one on the floor; both feet, for how far apart they are.
    const tall = low - top + 1, columns = (from: number) => { const has: number[] = []; for (let x = 0; x < width; x += 1) for (let y = Math.max(0, Math.round(from)); y <= low; y += 1) if (ink[y * width + x]) { has.push(x); break; } return has; };
    const down = columns(low - tall * 0.02), legs = columns(low - tall * 0.12);
    // (Of two feet on the floor: the wider blob.)
    let best = [0, -1], start = 0;
    down.forEach((x, i) => { if (i && x - down[i - 1] > 2) start = i; if (i - start > best[1] - best[0]) best = [start, i]; });
    const own = best[1] < 0 ? down : down.slice(best[0], best[1] + 1);
    return { tall, low, x: (own[0] + own[own.length - 1]) / 2, apart: legs[legs.length - 1] - legs[0] };
  });
  const seen = feet.filter((one) => one !== null);
  if (seen.length < 8) return null;
  const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] || 0, tall = middle(seen.map((one) => one.tall));
  // From drawing to drawing, as long as it is the same foot. The planted one goes back at an even pace, which is the most of them.
  const steps: Array<{ x: number; y: number }> = [];
  feet.forEach((one, i) => { const next = feet[i + 1]; if (one && next && Math.abs(next.x - one.x) < tall * 0.06) steps.push({ x: next.x - one.x, y: next.low - one.low }); });
  const back = steps.filter((step) => step.x > 0.3), forth = steps.filter((step) => step.x < -0.3), planted = back.length >= forth.length ? back : forth;
  const wide = Math.max(...seen.map((one) => one.apart)), narrow = Math.min(...seen.map((one) => one.apart)), pace = 1000 / ms / tall;
  const speed = Math.abs(middle(planted.map((step) => step.x))) * pace;
  if (speed < 0.12 || planted.length < seen.length * 0.3 || wide - narrow < tall * 0.06) return null;
  // A foot that goes up the picture: the character comes nearer.
  const down = (-planted.reduce((sum, step) => sum + step.y, 0) / planted.length) * pace;
  return { speed, down: Math.max(-speed / 2, Math.min(speed / 2, down)), to: planted === back ? "left" : "right", rest: Math.round(feet.findIndex((one) => one?.apart === narrow) * ms) };
}

const kept = new Map<string, Promise<Walk | null>>();
const DETAIL = 0.35, WIDE = 720, HIGH = 960, EDGE = 160;
async function look(assetUrl: string, durationMs: number, fps: number): Promise<Walk | null> {
  const drawn = createNativeCharacter({ assetUrl });
  if (!(await drawn.load().catch(() => false))) return null;
  const source = await resolvePoseSource(assetUrl), fit = await exportFitOf(assetUrl, source ? { doc: (await loadNativeDoc(source.flaUrl)).doc, item: source.item } : undefined);
  // (A stretched leg can reach past the player's box.)
  const canvas = document.createElement("canvas"), width = (canvas.width = Math.round((WIDE + EDGE * 2) * DETAIL)), height = (canvas.height = Math.round((HIGH + EDGE * 2) * DETAIL));
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!, pictures: Inked[] = [], step = 1000 / fps;
  for (let at = step / 2; at < durationMs; at += step) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawn.drawInto(ctx, new DOMMatrix([DETAIL, 0, 0, DETAIL, EDGE * DETAIL, EDGE * DETAIL]), at, fit);
    const { data } = ctx.getImageData(0, 0, width, height), ink = new Uint8Array(width * height);
    for (let i = 0; i < ink.length; i += 1) ink[i] = data[i * 4 + 3] > 100 ? 1 : 0;
    pictures.push({ width, height, ink });
  }
  return walkOf(pictures, step);
}
/** Measured once per pose. */
export function poseWalk(assetUrl: string, durationMs: number, fps: number): Promise<Walk | null> {
  let found = kept.get(assetUrl);
  if (!found) { found = look(assetUrl, durationMs, fps || 30).catch(() => null); kept.set(assetUrl, found); }
  return found;
}
