/**
 * Swap's "Match color against main" (the user's Swap updated.svg, 28 Dec 2026): the part coming in takes the colours of the part it replaces.
 *
 * Both parts are painted small (a GRID × GRID picture of which style shows where, worked out from the outlines), so what is hidden does not
 * count. Colours next to each other in hue and lightness are one family: a base (the most of it) and its shades (shadow, light). Families are
 * paired by where they are, the names of the parts they are in (Auto rig, or the symbols' own: hair with hair), how much there is of them and
 * how alike they are (on heads skin goes with skin and hair with hair only); lines (strokes, and outlines Illustrator expanded into thin fills) are paired with lines. In a pair the base becomes the
 * main part's base, a shadow its shadow, a light its light; a shade the main part does not have is made from its base, as much darker or
 * lighter as it was. What finds no partner (glasses, a cap) keeps its colours, and so do see-through shades of black and white (they darken
 * the matched colour under them), small whites (eyes, teeth) and pictures.
 *
 * Pure functions: no drawing, nothing stored. NativePoseEditor doSwap uses colourMatch, then recolouredCopies for the swapped copy.
 */
import type { Fill, FlaElement, InstanceElement, LibrarySymbol, Matrix, Path, ShapeElement, Stroke, Timeline } from "./fla/xfl";
import { fromHsl, hexOf, parseColour, toHsl, type Hsl } from "./native/colour";
import { innerFrame, layerStateAt } from "./native/evaluate";
import { mul } from "./native/library";

export type TimelineOf = (item: string) => Timeline | undefined;
/** A part to compare: how it is placed, its symbols, and what the parts inside it are called ("" or nothing: no real name). */
export type ColourPart = { element: InstanceElement; timelineOf: TimelineOf; nameOf: (item: string) => string };
/** Colour (#rrggbb, as in the file) → its new one, for fills and for strokes. */
export type ColourMatch = { fill: Map<string, string>; stroke: Map<string, string> };

const GRID = 64, CELLS = 16, BLOCK = GRID / CELLS;
/** Less solid than this, a colour is a veil over another one. */
const VEIL = 0.6;

// ---------- painting a part small
type Ink = { kind: "fill" | "stroke"; hex: string; thin: boolean; count: number; map: Float32Array; names: Map<string, number> };
type Painted = { inks: Map<string, Ink>; /** Every colour of the part, on any frame (blinks, mouths), "fill:#rrggbb" / "stroke:#rrggbb". */ all: Set<string> };
type Piece = { shape: ShapeElement; m: Matrix; name: string; clips: Uint8Array[] };

const coloursOf = (fill: Fill): Array<[string, number]> => (fill.t === "solid" ? [[fill.color, fill.alpha]] : fill.stops.map(([, color, alpha]) => [color, alpha]));
const hexed = (color: string) => { const c = parseColour(color); return c ? hexOf(c) : null; };

/** The outline as points on the page (curves cut into short lines). */
function flat(path: Path, m: Matrix): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [];
  let line: Array<[number, number]> = [], x = 0, y = 0;
  const put = (px: number, py: number) => line.push([m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]]);
  for (const c of path) {
    if (c[0] === "M") { if (line.length > 1) out.push(line); line = []; put(c[1], c[2]); x = c[1]; y = c[2]; }
    else if (c[0] === "L") { put(c[1], c[2]); x = c[1]; y = c[2]; }
    else if (c[0] === "Q") { for (let i = 1; i <= 5; i += 1) { const t = i / 5, u = 1 - t; put(u * u * x + 2 * u * t * c[1] + t * t * c[3], u * u * y + 2 * u * t * c[2] + t * t * c[4]); } x = c[3]; y = c[4]; }
    else { for (let i = 1; i <= 7; i += 1) { const t = i / 7, u = 1 - t; put(u ** 3 * x + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t ** 3 * c[5], u ** 3 * y + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t ** 3 * c[6]); } x = c[5]; y = c[6]; }
  }
  if (line.length > 1) out.push(line);
  return out;
}
/** The cells whose middle is inside the outlines (even-odd, as Animate fills). */
function inside(lines: Array<Array<[number, number]>>, on: (cell: number) => void) {
  for (let row = 0; row < GRID; row += 1) {
    const y = row + 0.5, cuts: number[] = [];
    for (const line of lines) for (let i = 0; i < line.length; i += 1) {
      const a = line[i], b = line[(i + 1) % line.length];
      if ((a[1] <= y) !== (b[1] <= y)) cuts.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    cuts.sort((p, q) => p - q);
    for (let i = 0; i + 1 < cuts.length; i += 2) for (let col = Math.max(0, Math.ceil(cuts[i] - 0.5)); col <= Math.min(GRID - 1, cuts[i + 1] - 0.5); col += 1) on(row * GRID + col);
  }
}
function along(lines: Array<Array<[number, number]>>, on: (cell: number) => void) {
  for (const line of lines) for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2));
    for (let s = 0; s < n; s += 1) {
      const x = Math.floor(a[0] + ((b[0] - a[0]) * s) / n), y = Math.floor(a[1] + ((b[1] - a[1]) * s) / n);
      if (x >= 0 && y >= 0 && x < GRID && y < GRID) on(y * GRID + x);
    }
  }
}
/** Area over half the outline's length: how thick a filled shape is (an expanded outline is thin all along). */
function thickness(lines: Array<Array<[number, number]>>): number {
  let area = 0, length = 0;
  for (const line of lines) for (let i = 0; i < line.length; i += 1) {
    const a = line[i], b = line[(i + 1) % line.length];
    area += a[0] * b[1] - b[0] * a[1]; length += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return length ? Math.abs(area) / length : 0;
}

function paint(part: ColourPart): Painted {
  const pieces: Array<Omit<Piece, "clips"> & { masks: Array<Array<{ shape: ShapeElement; m: Matrix }>> }> = [];
  // The shapes the part shows on its first frame, bottom first. `masks`: what each must be inside.
  const walk = (elements: FlaElement[], m: Matrix, name: string, offset: number, depth: number, masks: Array<Array<{ shape: ShapeElement; m: Matrix }>>, root = false) => {
    for (const el of elements) {
      if (el.k === "shape") pieces.push({ shape: el, m: mul(m, el.m), name, masks });
      if (el.k !== "instance" || el.movedUp || depth > 14) continue;
      const timeline = part.timelineOf(el.item);
      if (!timeline) continue;
      const own = root ? "" : part.nameOf(el.item), at = innerFrame(el, offset, timeline.length), placed = mul(m, el.m);
      const shows = (li: number): boolean => { const l = timeline.layers[li]; return !l.off && (l.parent == null || timeline.layers[l.parent]?.type !== "folder" || shows(l.parent)); };
      for (let li = timeline.layers.length - 1; li >= 0; li -= 1) {
        const layer = timeline.layers[li];
        if (layer.type === "folder" || layer.type === "guide" || layer.type === "mask" || !shows(li)) continue;
        const state = layerStateAt(layer, at);
        if (!state) continue;
        let inner = masks;
        const over = layer.parent != null ? timeline.layers[layer.parent] : undefined;
        if (over?.type === "mask") {
          const from = pieces.length, held = layerStateAt(over, at);
          if (held) walk(held.key.elements, placed, "", held.offset, depth + 1, []);
          inner = [...masks, pieces.splice(from).map(({ shape, m: where }) => ({ shape, m: where }))];
        }
        walk(state.key.elements, placed, own || name, state.offset, depth + 1, inner);
      }
    }
  };
  const e = part.element.m;
  walk([{ ...part.element, m: [e[0], e[1], e[2], e[3], 0, 0] }], [1, 0, 0, 1, 0, 0], "", 0, 0, [], true);

  // Its box, then everything on the grid.
  const outlines = pieces.map((piece) => ({ piece, fills: piece.shape.fills.map((f) => f.paths.flatMap((p) => flat(p, piece.m))), strokes: piece.shape.strokes.map((s) => s.paths.flatMap((p) => flat(p, piece.m))) }));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of outlines) if (!o.piece.masks.length) for (const line of [...o.fills.flat(), ...o.strokes.flat()]) for (const [x, y] of line) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (!(x1 > x0) || !(y1 > y0)) for (const o of outlines) for (const line of [...o.fills.flat(), ...o.strokes.flat()]) for (const [x, y] of line) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const sx = GRID / Math.max(x1 - x0, 1e-6), sy = GRID / Math.max(y1 - y0, 1e-6);
  const fit = (lines: Array<Array<[number, number]>>) => lines.map((line) => line.map(([x, y]) => [(x - x0) * sx, (y - y0) * sy] as [number, number]));
  const top: Array<{ keys: string[]; name: string } | null> = new Array(GRID * GRID).fill(null), lineTop = top.slice();
  const thick = new Map<string, number>();
  const maskCells = new Map<object, Uint8Array>();
  const clipOf = (mask: Array<{ shape: ShapeElement; m: Matrix }>) => {
    let cells = maskCells.get(mask);
    if (!cells) {
      const made = new Uint8Array(GRID * GRID);
      for (const { shape, m } of mask) for (const f of shape.fills) inside(fit(f.paths.flatMap((p) => flat(p, m))), (cell) => { made[cell] = 1; });
      maskCells.set(mask, cells = made);
    }
    return cells;
  };
  for (const { piece, fills, strokes } of outlines) {
    const clips = piece.masks.map(clipOf), open = (cell: number) => clips.every((clip) => clip[cell]);
    piece.shape.fills.forEach((f, i) => {
      const solid = coloursOf(f.style).filter(([, alpha]) => alpha >= VEIL);
      if (!solid.length) return;
      const keys = [...new Set(solid.map(([color]) => hexed(color)).filter((h): h is string => Boolean(h)).map((h) => `fill:${h}`))];
      const lines = fit(fills[i]), here = thickness(lines);
      for (const key of keys) thick.set(key, Math.max(thick.get(key) ?? 0, here));
      const entry = { keys, name: piece.name };
      inside(lines, (cell) => { if (open(cell)) { top[cell] = entry; lineTop[cell] = null; } });
    });
    piece.shape.strokes.forEach((s, i) => {
      const [first] = coloursOf(s.style.fill), hex = first && first[1] >= VEIL ? hexed(first[0]) : null;
      if (!hex) return;
      const entry = { keys: [`stroke:${hex}`], name: piece.name };
      along(fit(strokes[i]), (cell) => { if (open(cell)) lineTop[cell] = entry; });
    });
  }
  const inks: Painted["inks"] = new Map();
  for (const cells of [top, lineTop]) cells.forEach((entry, cell) => {
    if (!entry) return;
    const share = 1 / entry.keys.length, at = Math.floor(Math.floor(cell / GRID) / BLOCK) * CELLS + Math.floor((cell % GRID) / BLOCK);
    for (const key of entry.keys) {
      let ink = inks.get(key);
      if (!ink) inks.set(key, ink = { kind: key.startsWith("fill") ? "fill" : "stroke", hex: key.slice(key.indexOf(":") + 1), thin: !key.startsWith("fill") || (thick.get(key) ?? 0) < 1.3, count: 0, map: new Float32Array(CELLS * CELLS), names: new Map() });
      ink.count += share; ink.map[at] += share; ink.names.set(entry.name, (ink.names.get(entry.name) || 0) + share);
    }
  });
  return { inks, all: coloursIn(part.timelineOf, part.element.item) };
}
/** Every colour of the symbol, on any frame: "fill:#rrggbb" / "stroke:#rrggbb". */
function coloursIn(timelineOf: TimelineOf, item: string): Set<string> {
  const all = new Set<string>();
  for (const one of symbolsIn(timelineOf, item)) eachShape(timelineOf(one)!, (shape) => inkOf(shape, all));
  return all;
}
function inkOf(shape: ShapeElement, all: Set<string>) {
  for (const style of fillsOf(shape)) for (const [color] of coloursOf(style)) { const h = hexed(color); if (h) all.add(`fill:${h}`); }
  for (const style of strokesOf(shape)) for (const [color] of coloursOf(style.fill)) { const h = hexed(color); if (h) all.add(`stroke:${h}`); }
}
const fillsOf = (shape: ShapeElement): Fill[] => [...shape.fills.map((f) => f.style), ...Object.values(shape.fillStyles)];
const strokesOf = (shape: ShapeElement): Stroke[] => [...shape.strokes.map((s) => s.style), ...Object.values(shape.strokeStyles)];
function eachShape(timeline: Timeline, then: (shape: ShapeElement) => void) {
  for (const layer of timeline.layers) for (const key of layer.frames) for (const el of key.elements) if (el.k === "shape") then(el);
}
/** The symbol and every symbol inside it. */
function symbolsIn(timelineOf: TimelineOf, item: string): Set<string> {
  const seen = new Set<string>(), todo = [item];
  for (let one = todo.pop(); one !== undefined; one = todo.pop()) {
    const timeline = seen.has(one) ? undefined : timelineOf(one);
    if (!timeline) continue;
    seen.add(one);
    for (const layer of timeline.layers) for (const key of layer.frames) for (const el of key.elements) if (el.k === "instance") todo.push(el.item);
  }
  return seen;
}

// ---------- families
type Family = { base: Ink; hsl: Hsl; shades: Array<{ ink: Ink; hsl: Hsl }>; count: number; map: Float32Array; names: Map<string, number>; share: number };
const hslOf = (hex: string) => toHsl(parseColour(hex)!);
const turn = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
/** Grey, black or white: no hue to speak of (a very dark or very pale colour's hue does not show). */
const grey = (c: Hsl) => c.s < 0.1 || c.l < 0.07 || c.l > 0.96;
const relatives = (a: Hsl, b: Hsl) => Math.abs(a.l - b.l) <= 0.24 && (grey(a) || grey(b) ? grey(a) && grey(b) : turn(a.h, b.h) <= 14 && Math.abs(a.s - b.s) <= 0.45);
const total = (names: Map<string, number>) => [...names.values()].reduce((sum, n) => sum + n, 0) || 1;
/** How much two lots of ink are in parts of the same names, 0…1; null when either has no named parts. */
function nameShare(a: Map<string, number>, b: Map<string, number>): number | null {
  if (![...a.keys()].some(Boolean) || ![...b.keys()].some(Boolean)) return null;
  const ta = total(a), tb = total(b);
  let same = 0;
  for (const [name, n] of a) if (b.has(name)) same += Math.min(n / ta, b.get(name)! / tb);
  return same;
}
function familiesOf(inks: Ink[]): Family[] {
  const all = inks.reduce((sum, ink) => sum + ink.count, 0) || 1, families: Family[] = [];
  for (const ink of [...inks].sort((a, b) => b.count - a.count)) {
    const hsl = hslOf(ink.hex);
    // A shade is less than its base, and in the same named part (dark hair is no shadow of the skin).
    const home = families.filter((f) => relatives(hsl, f.hsl) && ink.count < f.base.count * 0.8 && (nameShare(ink.names, f.base.names) ?? 1) > 0.05)
      .sort((a, b) => Math.abs(a.hsl.l - hsl.l) - Math.abs(b.hsl.l - hsl.l))[0];
    if (!home) { families.push({ base: ink, hsl, shades: [], count: ink.count, map: ink.map.slice(), names: new Map(ink.names), share: 0 }); continue; }
    home.shades.push({ ink, hsl }); home.count += ink.count;
    ink.map.forEach((v, i) => { home.map[i] += v; });
    for (const [name, n] of ink.names) home.names.set(name, (home.names.get(name) || 0) + n);
  }
  for (const f of families) f.share = f.count / all;
  return families;
}

// ---------- pairing
/** A map softened by a cell each way, so two drawings need not line up exactly. */
function soft(map: Float32Array, mirrored = false): Float32Array {
  const out = new Float32Array(map.length);
  for (let y = 0; y < CELLS; y += 1) for (let x = 0; x < CELLS; x += 1) {
    const v = map[y * CELLS + (mirrored ? CELLS - 1 - x : x)];
    if (v) for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) { const at = (y + dy) * CELLS + x + dx; if (y + dy >= 0 && y + dy < CELLS && x + dx >= 0 && x + dx < CELLS) out[at] += v / (1 + Math.abs(dx) + Math.abs(dy)); }
  }
  return out;
}
function overlap(a: Float32Array, b: Float32Array): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i += 1) { ab += a[i] * b[i]; aa += a[i] * a[i]; bb += b[i] * b[i]; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
}
function alike(a: string, b: string): number {
  const p = parseColour(a)!, q = parseColour(b)!;
  return 1 - Math.sqrt((p.r - q.r) ** 2 + (p.g - q.g) ** 2 + (p.b - q.b) ** 2) / 441.7;
}
const white = (c: Hsl) => c.l > 0.9 && (c.s < 0.3 || c.l > 0.96);
const LINE_PAIR = 0.42, FILL_PAIR = 0.52;
/** Less of a part than this is a detail (lips, a button, glasses), not one of its areas. */
const DETAIL = 0.06;
/** Skin as characters are drawn, from pale to dark brown. */
const skin = (c: Hsl) => !grey(c) && c.h >= 8 && c.h <= 45 && c.s >= 0.2 && c.l >= 0.28 && c.l <= 0.92;
/** Hair: black, dark brown, grey or white (a turban's maroon or cream is not). */
const hair = (c: Hsl) => grey(c) || c.s < 0.12 || (c.l <= 0.3 && (c.h <= 50 || c.h >= 355));
const biggest = (families: Family[], test: (c: Hsl) => boolean) => families.filter((f) => test(f.hsl)).sort((a, b) => b.count - a.count)[0];
const FACE_WORDS = /\b(hair|eyes?|eye ?brows?|brows?|nose|mouth|lips?|teeth|beard|moustache|mustache|ears?|face|head)\b/;
/** Both parts are heads or faces: skin on both, and the whites of eyes or a part named for a face on one, or many colours on both (a hand has a few). */
const areFaces = (a: Family[], b: Family[]) => Boolean(biggest(a, skin) && biggest(b, skin)) && ([a, b].some((list) => list.some((f) =>
  (f.share < DETAIL && (white(f.hsl) || (f.hsl.l > 0.8 && f.hsl.s < 0.2))) || [...f.names.keys()].some((name) => FACE_WORDS.test(name))))
  || [a, b].every((list) => list.reduce((n, f) => n + 1 + f.shades.length, 0) >= 8));
/** Whether two families may go together at all; `faces`: heads, where a wrong pair shows at once (hair in a turban's colour, white glasses). */
function mayPair(a: Family, b: Family, faces: boolean, lines: boolean): boolean {
  // The whites of the eyes and the teeth are white on everyone; a white shirt can become a blue one.
  if (white(a.hsl) !== white(b.hsl) && Math.min(a.share, b.share) < 0.12) return false;
  const hues = grey(a.hsl) || grey(b.hsl) ? (grey(a.hsl) && grey(b.hsl) ? 0 : 180) : turn(a.hsl.h, b.hsl.h), light = Math.abs(a.hsl.l - b.hsl.l);
  if (lines) return !faces || (light <= 0.35 && (hues <= 25 || (a.hsl.l < 0.25 && b.hsl.l < 0.25)));
  if (Math.min(a.share, b.share) < DETAIL) {
    // Lips with lips; glasses, pupils and eye whites stay as they are on a face.
    if (Math.min(a.share, b.share) / Math.max(a.share, b.share) < 0.2) return false;
    return faces ? hues <= 25 && !grey(a.hsl) && light <= 0.3 : hues <= 40 && light <= 0.35;
  }
  return !faces || (skin(a.hsl) === skin(b.hsl) && hair(a.hsl) === hair(b.hsl)) || (nameShare(a.names, b.names) ?? 0) > 0.5;
}

function pairs(incoming: Family[], main: Family[], mirrored: boolean, least: number, faces: boolean, areLines = false): { list: Array<[Family, Family]>; score: number } {
  const ownSkin = biggest(incoming, skin), mainSkin = biggest(main, skin);
  const maps = new Map(main.map((f) => [f, soft(f.map, mirrored)]));
  const scored: Array<{ a: Family; b: Family; score: number }> = [];
  for (const a of incoming) {
    const here = soft(a.map);
    for (const b of main) {
      // On two faces the skin is the skin, wherever a turban or a beard leaves it showing.
      const skins = faces && !areLines && a === ownSkin && b === mainSkin;
      if (!skins && !mayPair(a, b, faces, areLines)) continue;
      const names = nameShare(a.names, b.names), area = Math.sqrt(Math.min(a.share, b.share) / Math.max(a.share, b.share));
      const score = (0.45 * overlap(here, maps.get(b)!) + 0.2 * area + 0.25 * alike(a.base.hex, b.base.hex) + (names == null ? 0 : 0.45 * names)) / (names == null ? 0.9 : 1.35);
      if (skins) scored.push({ a, b, score: 1 + score }); else if (score >= least) scored.push({ a, b, score });
    }
  }
  scored.sort((p, q) => q.score - p.score);
  const list: Array<[Family, Family]> = [], used = new Set<Family>();
  let score = 0;
  for (const one of scored) {
    if (used.has(one.a) || used.has(one.b)) continue;
    used.add(one.a); used.add(one.b); list.push([one.a, one.b]); score += one.score * one.a.share;
  }
  return { list, score };
}

/** `hex` moved as `from` moves to `to`: as much darker or lighter, the hue and the strength of colour following. */
function moved(hex: string, from: Hsl, to: Hsl): string {
  const c = hslOf(hex), dh = grey(c) || grey(from) ? 0 : ((c.h - from.h + 540) % 360) - 180;
  return hexOf(fromHsl(to.h + dh, grey(to) ? to.s : to.s + (grey(from) || grey(c) ? 0 : c.s - from.s), Math.max(0.02, Math.min(0.98, to.l + (c.l - from.l))), 1));
}

/** The colours of each pair of families: the base to the base, a shade to the main part's own shade, else as much darker or lighter as it was. */
function pairUp(matched: Array<[Family, Family]>, out: ColourMatch, known: Set<string>) {
  const set = (ink: Ink, to: string) => { const id = `${ink.kind}:${ink.hex}`; if (known.has(id)) return; out[ink.kind].set(ink.hex, to); known.add(id); };
  for (const [from, to] of matched) {
    set(from.base, to.base.hex);
    const left = [...to.shades];
    for (const shade of [...from.shades].sort((p, q) => q.ink.count - p.ink.count)) {
      const by = shade.hsl.l - from.hsl.l;
      // The main part's own shadow for a shadow, its light for a light: the nearest in strength.
      const best = left.map((s) => ({ s, by: s.hsl.l - to.hsl.l })).filter((s) => Math.sign(s.by) === Math.sign(by) && Math.abs(s.by - by) <= 0.16).sort((p, q) => Math.abs(p.by - by) - Math.abs(q.by - by))[0];
      if (best) left.splice(left.indexOf(best.s), 1);
      set(shade.ink, best ? best.s.ink.hex : moved(shade.ink.hex, from.hsl, to.hsl));
    }
  }
}

/** What each colour of the `incoming` part becomes to go with the `main` part it replaces. Colours that stay are left out. */
export function colourMatch(incoming: ColourPart, main: ColourPart): ColourMatch {
  const a = paint(incoming), b = paint(main), out: ColourMatch = { fill: new Map(), stroke: new Map() };
  const split = (painted: Painted, thin: boolean) => familiesOf([...painted.inks.values()].filter((ink) => ink.thin === thin && ink.count >= 0.5));
  const areas = [split(a, false), split(b, false)], lines = [split(a, true), split(b, true)];
  const faces = areFaces(areas[0], areas[1]);
  // One facing left, the other right: whichever way they go together better.
  const straight = pairs(areas[0], areas[1], false, FILL_PAIR, faces), turned = pairs(areas[0], areas[1], true, FILL_PAIR, faces);
  const mirrored = turned.score > straight.score;
  const matched = [...(mirrored ? turned : straight).list, ...pairs(lines[0], lines[1], mirrored, LINE_PAIR, faces, true).list];
  const known = new Set<string>();
  pairUp(matched, out, known);
  // Areas with no partner stay as they are; lines, details, colours not seen on the first frame (a blink's eyelid) or see-through ones
  // follow the matched area they are a shade of (the folds of a turban).
  for (const family of areas[0]) if (family.share >= DETAIL) for (const ink of [family.base, ...family.shades.map((s) => s.ink)]) known.add(`${ink.kind}:${ink.hex}`);
  for (const key of a.all) {
    if (known.has(key)) continue;
    const kind = key.startsWith("fill") ? "fill" as const : "stroke" as const, hex = key.slice(key.indexOf(":") + 1), hsl = hslOf(hex);
    const same = out.fill.get(hex) ?? out.stroke.get(hex);
    if (same) { out[kind].set(hex, same); continue; }
    if (grey(hsl)) continue;
    const home = matched.filter(([from]) => !grey(from.hsl) && relatives(hsl, from.hsl)).sort((p, q) => Math.abs(p[0].hsl.l - hsl.l) - Math.abs(q[0].hsl.l - hsl.l))[0];
    if (home) out[kind].set(hex, moved(hex, home[0].hsl, home[1].hsl));
  }
  for (const map of [out.fill, out.stroke]) for (const [from, to] of map) if (from === to) map.delete(from);
  return out;
}

/**
 * The same for a whole arm of another character (upper arm, forearm, hand, from the shoulder outwards, on both sides): its skin becomes the
 * main character's skin and its sleeve the main one's sleeve, wherever each ends (a short sleeve stays a short sleeve). Skin is what the hand
 * is mostly made of. A sleeve on a bare-armed character takes the skin's colour. `also`: everything the movement draws (other
 * hands, a folded sleeve, loose drawings), whose colours follow the ones matched; `brushes`: the art brushes' pictures (SVG) among it.
 */
export function armColourMatch(incoming: ColourPart[], main: ColourPart[], also: FlaElement[] = [], brushes: string[] = []): ColourMatch {
  const out: ColourMatch = { fill: new Map(), stroke: new Map() }, known = new Set<string>();
  const sides = [incoming, main].map((parts) => {
    const painted = parts.map(paint), areas = painted.map((one) => familiesOf([...one.inks.values()].filter((ink) => !ink.thin && ink.count >= 0.5)));
    const hand = areas[areas.length - 1] ?? [], flesh = biggest(hand, skin) ?? hand[0];
    const bare = (f: Family) => Boolean(flesh) && relatives(f.hsl, flesh.hsl) && [flesh.base, ...flesh.shades.map((shade) => shade.ink)].some((ink) => alike(ink.hex, f.base.hex) > 0.95);
    // The arm above the hand, what is not skin: the sleeve first, then its trimmings.
    const cloth = areas.slice(0, -1).flat().filter((f) => !bare(f)).sort((a, b) => b.count - a.count);
    return { painted, flesh, bared: areas.slice(0, -1).flat().filter(bare), cloth };
  });
  const [a, b] = sides;
  if (!a.flesh || !b.flesh) return out;
  const matched: Array<[Family, Family]> = [[a.flesh, b.flesh], ...a.bared.map((f): [Family, Family] => [f, b.flesh!])];
  const sleeve = a.cloth[0], theirs = b.cloth[0] ?? b.flesh;
  // (The same cloth is on the upper arm and the forearm. A trimming, an embroidered cuff, keeps its colours.)
  if (sleeve) for (const f of a.cloth) if (f === sleeve || relatives(f.hsl, sleeve.hsl)) matched.push([f, theirs]);
  pairUp(matched, out, known);
  for (const f of a.cloth) for (const ink of [f.base, ...f.shades.map((shade) => shade.ink)]) known.add(`${ink.kind}:${ink.hex}`);
  // Everything else, and the outlines, follow the area they are a shade of.
  const all = new Set(a.painted.flatMap((one) => [...one.all]));
  for (const item of new Set(also.flatMap((el) => (el.k === "instance" ? [el.item] : [])))) for (const id of coloursIn(incoming[0].timelineOf, item)) all.add(id);
  for (const el of also) if (el.k === "shape") inkOf(el, all);
  for (const svg of brushes) for (const color of svg.match(HEX) ?? []) { const h = hexed(color); if (h) all.add(`fill:${h}`); }
  for (const id of all) {
    if (known.has(id)) continue;
    const kind = id.startsWith("fill") ? "fill" as const : "stroke" as const, hex = id.slice(id.indexOf(":") + 1), hsl = hslOf(hex);
    const same = out.fill.get(hex) ?? out.stroke.get(hex);
    if (same) { out[kind].set(hex, same); continue; }
    if (grey(hsl)) continue;
    const near = (f: Family) => relatives(hsl, f.hsl) || (!grey(f.hsl) && turn(hsl.h, f.hsl.h) <= 20 && hsl.l < f.hsl.l && hsl.l > 0.12);
    const home = matched.filter(([from]) => near(from)).sort((p, q) => alike(q[0].base.hex, hex) - alike(p[0].base.hex, hex))[0];
    if (home) out[kind].set(hex, moved(hex, home[0].hsl, home[1].hsl));
  }
  for (const map of [out.fill, out.stroke]) for (const [from, to] of map) if (from === to) map.delete(from);
  return out;
}

// ---------- the recoloured copy
const HEX = /#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi;
/** An art brush's picture in the matched colours (the same text when none changes). */
export const recolouredBrush = (svg: string, match: ColourMatch): string => svg.replace(HEX, (color) => { const h = hexed(color); return (h && (match.fill.get(h) ?? match.stroke.get(h))) || color; });
/** Puts the matched colours on a drawing (`changes`: whether it holds any of them). `brushes`: art brushes with a recoloured copy, old → new. */
export function painterOf(match: ColourMatch, brushes?: Map<string, string>): { changes: (shape: ShapeElement) => boolean; shape: (shape: ShapeElement) => ShapeElement } {
  const stop = (map: Map<string, string>, color: string) => { const h = hexed(color); return (h && map.get(h)) || color; };
  const styles = new Map<Fill, Fill>(), lineStyles = new Map<Fill, Fill>();
  const fill = (style: Fill, stroke: boolean): Fill => {
    const kept = stroke ? lineStyles : styles, found = kept.get(style);
    if (found) return found;
    const map = stroke ? match.stroke : match.fill;
    let next: Fill = style;
    if (style.t === "solid") { const color = stop(map, style.color); if (color !== style.color) next = { ...style, color }; }
    else { const stops = style.stops.map(([at, color, alpha]) => [at, stop(map, color), alpha] as [number, string, number]); if (stops.some((s, i) => s[1] !== style.stops[i][1])) next = { ...style, stops }; }
    kept.set(style, next);
    return next;
  };
  const line = (style: Stroke): Stroke => { const next = fill(style.fill, true), brush = style.brush && brushes?.get(style.brush); return next === style.fill && !brush ? style : { ...style, fill: next, ...(brush ? { brush } : {}) }; };
  const changes = (shape: ShapeElement) => fillsOf(shape).some((s) => fill(s, false) !== s) || strokesOf(shape).some((s) => line(s) !== s);
  return { changes, shape: (el) => (changes(el) ? {
    ...el, fills: el.fills.map((f) => ({ ...f, style: fill(f.style, false) })), strokes: el.strokes.map((s) => ({ ...s, style: line(s.style) })),
    fillStyles: Object.fromEntries(Object.entries(el.fillStyles).map(([n, s]) => [n, fill(s, false)])),
    strokeStyles: Object.fromEntries(Object.entries(el.strokeStyles).map(([n, s]) => [n, line(s)])),
  } : el) };
}
/**
 * Copies of the symbols `item` is made of that hold a matched colour (and of those they sit in), in those colours; the originals are not
 * touched, so the same part elsewhere keeps its own. `nameFor`: what a copy is called. Null when no colour changes.
 */
export function recolouredCopies(item: string, symbolOf: (item: string) => LibrarySymbol | undefined, timelineOf: TimelineOf, match: ColourMatch, nameFor: (item: string) => string, brushes?: Map<string, string>): { item: string; symbols: Record<string, LibrarySymbol> } | null {
  const { changes, shape: recoloured } = painterOf(match, brushes);
  const items = symbolsIn(timelineOf, item), copied = new Set<string>();
  for (const one of items) eachShape(timelineOf(one)!, (shape) => { if (!copied.has(one) && changes(shape)) copied.add(one); });
  // What holds a copied symbol is copied too, up to the part itself.
  for (let more = true; more;) {
    more = false;
    for (const one of items) if (!copied.has(one) && timelineOf(one)!.layers.some((l) => l.frames.some((k) => k.elements.some((el) => el.k === "instance" && copied.has(el.item))))) { copied.add(one); more = true; }
  }
  if (!copied.has(item)) return null;
  const symbols: Record<string, LibrarySymbol> = {};
  for (const one of copied) {
    const symbol = symbolOf(one), timeline = timelineOf(one)!, name = nameFor(one);
    symbols[name] = {
      name, type: symbol?.type ?? "graphic", warnings: symbol?.warnings ?? [],
      timeline: { ...timeline, layers: timeline.layers.map((layer) => ({ ...layer, frames: layer.frames.map((key) => ({ ...key, elements: key.elements.map((el): FlaElement => {
        if (el.k === "instance") return copied.has(el.item) ? { ...el, item: nameFor(el.item) } : el;
        if (el.k !== "shape" || !changes(el)) return el;
        return recoloured(el);
      }) })) })) },
    };
  }
  return { item: nameFor(item), symbols };
}

/** A short name for a text, always the same for the same text (FNV-1a style, two halves). */
export function shortHash(text: string): string {
  let a = 0x811c9dc5, b = 0x1000193;
  for (let i = 0; i < text.length; i += 1) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x85ebca6b); }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
