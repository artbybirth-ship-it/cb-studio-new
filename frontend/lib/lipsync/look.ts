// Matching a character's mouth drawings to the sounds without the user: by the frame labels in its .fla ("Ah", "M, B, Neutral"), or by
// looking at the drawings (closed, teeth, round, open, tongue). Works on plain pixels and timelines, so it can be tested without a page.
import { frameFor, nearestTo, VISEMES, type BuiltIn, type MouthChart } from "./mouth";

type Frames = { layers: Array<{ frames: Array<{ i: number; d: number; label?: string; elements: unknown[] }> }>; length: number };

/** Other names people give the same mouths (Animate's own, the classic mouth charts, plain words). */
const NAMES: Record<BuiltIn, string> = {
  Neutral: "neutral closed close rest resting silence silent sil normal idle default x", Ah: "ah aa a ai aah open wide आ", B: "b p bp pb बी ब प भ",
  D: "d t n k g dt td tdn cdgknrsthyz consonant consonants", Ee: "ee e i ea eh ih ei ई इ ए", F: "f v fv vf ph", L: "l ल", M: "m mm म mbp bmp pbm mpb",
  Oh: "oh o au aw ओ औ", R: "r er र", S: "s sh ch j z ts zh teeth स श च ज", Th: "th dh थ द ध", Uh: "uh u ə schwa अ", "W-Oo": "woo w oo q ou uw wq qw ooh उ ऊ",
};
const BY_NAME = new Map<string, BuiltIn>(VISEMES.flatMap((sound) => NAMES[sound].normalize("NFC").split(" ").map((name) => [name, sound] as const)));
/** The sounds a frame label names: "Ah", "M, B, Neutral", "mouth_oh 2". */
export function soundsOf(label: string): BuiltIn[] {
  const found = new Set<BuiltIn>();
  for (const part of label.normalize("NFC").toLowerCase().split(/[,;/|&+]+|\band\b/)) {
    const words = part.replace(/^\s*(mouth|lips?|lip[\s_-]?sync|viseme|phoneme|sound)[\s_:.-]+/, "").replace(/[\s_.-]*\d+\s*$/, "").trim();
    const whole = BY_NAME.get(words.replace(/[\s_.-]+/g, "")) || (words && words.length <= 2 ? nearestTo(words) : null);
    if (whole) { found.add(whole); if (whole === "M" && words.replace(/[^a-z]/g, "").length === 3 && /b/.test(words)) found.add("B"); continue; }
    // "M B P" with only spaces between.
    const each = words.split(/[\s_.]+/).map((word) => BY_NAME.get(word));
    if (each.length > 1 && each.every(Boolean)) each.forEach((sound) => found.add(sound!));
  }
  return [...found];
}
/** The sounds a drawing's symbol is named after ("c,d,n,r,e,s,t,x,zee copy 2", "b&#044m&#044p"). `sure` false: letters that may stand for part of another sound there. */
export function soundsNamed(item: string): Array<{ sound: BuiltIn; sure: boolean }> {
  const name = item.split("/").pop()!.replace(/&#0*(\d+);?/g, (_, code) => String.fromCharCode(Number(code))).replace(/(\s+copy(\s*\d+)?)+\s*$/i, "");
  const parts = name.toLowerCase().split(/[,;|&+]+/).map((one) => one.trim()).filter(Boolean), has = (...some: string[]) => some.some((one) => parts.includes(one));
  if (parts.length < 2) return soundsOf(name).map((sound) => ({ sound, sure: true }));
  return parts.flatMap((part) => {
    // "a, i": as in "eye"; "o, u, w": a round "oo"; an x among other letters is not the closed mouth.
    if (part === "x") return [];
    if (part === "u" && has("o", "w")) return [{ sound: "W-Oo" as const, sure: false }];
    return soundsOf(part).map((sound) => ({ sound, sure: !(part === "i" && has("a")) }));
  });
}
/** The matching the .fla itself gives: each keyframe's label, or the name of the symbol it shows, names the sounds that drawing is for. Null: nothing there says so. */
export function labelledMouths(timeline: Frames | undefined, named: boolean): MouthChart | null {
  const chart: MouthChart = {};
  for (const layer of timeline?.layers || []) for (const key of layer.frames) for (const sound of key.label ? soundsOf(key.label) : []) if (chart[sound] == null || key.i < chart[sound]) chart[sound] = key.i;
  const count = Object.keys(chart).length;
  if (count >= 3 || (named && count > 0)) return chart;
  // No labels: the names of the drawings, when several of them say a sound.
  const byName: MouthChart = {}, says = (timeline?.layers || []).flatMap((layer) => layer.frames.flatMap((key) => {
    const [only, more] = key.elements as Array<{ k?: string; item?: string }>;
    return only?.k === "instance" && only.item && !more ? [{ i: key.i, sounds: soundsNamed(only.item) }] : [];
  }));
  if (new Set(says.filter((one) => one.sounds.length).map((one) => one.i)).size < 4) return null;
  for (const sure of [true, false]) for (const { i, sounds } of says) for (const one of sounds) if (one.sure === sure) byName[one.sound] ??= i;
  if (Object.keys(byName).length < 4) return null;
  // (A sound no drawing is named after has the nearest one.)
  for (const sound of VISEMES) { const near = byName[sound] ?? frameFor(byName, sound); if (near != null) byName[sound] = near; }
  return byName;
}

/** cyrb53: 53 bits, plenty for telling a few thousand drawings apart. */
export function hashOf(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
/** What a set of drawings is known by: the same for exact copies of a symbol, whatever they are called (labels count: a labelled set is another). */
export function drawingsKey(timelineOf: (item: string) => Frames | undefined, item: string): string {
  const seen = new Map<string, string>();
  const read = (name: string, depth: number): string => {
    const had = seen.get(name);
    if (had) return had;
    seen.set(name, "·");
    const timeline = timelineOf(name);
    const text = !timeline || depth > 8 ? "?" : JSON.stringify(timeline.layers.map((layer) => layer.frames.map((key) => [key.i, key.d, key.label || "", key.elements])), function (field, value) {
      if (typeof value === "number") return Math.round(value * 100) / 100;
      if (field === "item" && typeof value === "string") return read(value, depth + 1);
      if (field === "name" || field === "cubics") return undefined;
      return value;
    });
    const key = hashOf(text);
    seen.set(name, key);
    return key;
  };
  return read(item, 0);
}

export type Picture = { width: number; height: number; data: Uint8ClampedArray };
/** What one drawing shows of the inside of the mouth, in parts of the widest one: dark, teeth, tongue; the opening's width and height;
 *  `up`: how much of the tongue touches the upper teeth (0 … 1), as for L; a tongue lying down has the dark above it;
 *  `tall`: its height in that of the opening; `thin`: all white, thin lines of teeth too. */
export type Seen = { empty: boolean; dark: number; teeth: number; tongue: number; area: number; w: number; h: number; up: number; tall: number; thin: number };
const DARK = 1, WHITE = 2, PINK = 3;
const lightOf = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
const kindOf = (r: number, g: number, b: number, black: number) => {
  const light = lightOf(r, g, b);
  if (light < black) return DARK;
  if (light > 175 && Math.max(r, g, b) - Math.min(r, g, b) < 40) return WHITE;
  return r > 150 && r - g > 45 && b > g - 22 && b < r - 20 ? PINK : 0;
};
const bin = (r: number, g: number, b: number) => ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);

/** Looks at every drawing of a set (all at one size and place). */
export function lookAt(pictures: Picture[]): Seen[] {
  if (!pictures.length) return [];
  const { width: W, height: H } = pictures[0], size = W * H;
  const inks = pictures.map(({ data }) => {
    const colours = new Int32Array(32768);
    let ink = 0;
    for (let i = 0; i < size * 4; i += 4) if (data[i + 3] > 250) { ink += 1; colours[bin(data[i], data[i + 1], data[i + 2])] += 1; }
    return { ink, colours };
  });
  // A colour that nearly every drawing has is the face (a moustache, the outline, lipstick), not the opening.
  const full = inks.filter((one) => one.ink > size / 500), face = new Uint8Array(32768);
  for (let c = 0; c < 32768; c += 1) {
    const most = Math.max(0, ...full.map((one) => one.colours[c]));
    if (most && full.filter((one) => one.colours[c] > most * 0.1).length >= full.length * 0.9) face[c] = 1;
  }
  // The inside is darker than the skin (in some files a brown): the skin is the biggest middle colour.
  let skin = 0, much = 0;
  for (let c = 0; c < 32768; c += 1) {
    const light = lightOf(((c >> 10) << 3) + 4, (((c >> 5) & 31) << 3) + 4, ((c & 31) << 3) + 4);
    if (light < 70 || light > 215) continue;
    let sum = 0;
    for (const one of full) sum += one.colours[c];
    if (sum > much) { much = sum; skin = light; }
  }
  const black = Math.max(50, Math.min(88, skin * 0.72 || 62));
  const kinds = pictures.map(({ data }) => {
    const kind = new Uint8Array(size);
    for (let p = 0, i = 0; p < size; p += 1, i += 4) if (data[i + 3] > 250 && !face[bin(data[i], data[i + 1], data[i + 2])]) kind[p] = kindOf(data[i], data[i + 1], data[i + 2], black);
    return kind;
  });
  const count = (kind: Uint8Array, which: number) => { let n = 0; for (let y = 3; y < H - 3; y += 1) for (let x = 3; x < W - 3; x += 1) { const p = y * W + x; if (kind[p] === which && kind[p - 3] === which && kind[p + 3] === which && kind[p - 3 * W] === which && kind[p + 3 * W] === which) n += 1; } return n; };
  // Some moustaches are as black as the inside: then what has that black where most drawings do not is the opening.
  // So it is when no drawing has any dark left, or one with teeth has much that was taken for the moustache.
  if (full.length > 2) {
    const often = new Uint8Array(size), was = pictures.map(({ data }) => { const dark = new Uint8Array(size); for (let p = 0, i = 0; p < size; p += 1, i += 4) if (data[i + 3] > 250 && face[bin(data[i], data[i + 1], data[i + 2])] && lightOf(data[i], data[i + 1], data[i + 2]) < Math.min(62, black)) dark[p] = 1; return dark; });
    for (let p = 0; p < size; p += 1) { let n = 0; for (const one of was) n += one[p]; if (n >= full.length * 0.5) often[p] = 1; }
    const near = new Uint8Array(size), R = Math.max(2, Math.round(W / 50));
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) if (often[y * W + x])
      for (let v = Math.max(0, y - R); v <= Math.min(H - 1, y + R); v += 1) near.fill(1, v * W + Math.max(0, x - R), v * W + Math.min(W - 1, x + R) + 1);
    const more = was.map((dark) => dark.map((one, p) => (one && !near[p] ? DARK : 0)));
    const has = kinds.map((kind) => count(kind, DARK)), white = kinds.map((kind) => count(kind, WHITE)), extra = more.map((one) => count(one, DARK));
    const biggest = Math.max(...kinds.map((_, n) => has[n] + white[n] + extra[n]));
    if (Math.max(...has) < size * 0.004 || extra.some((one, n) => one > biggest * 0.25 && has[n] < one * 0.1 && white[n] > one * 0.3))
      more.forEach((dark, n) => { for (let p = 0; p < size; p += 1) if (dark[p]) kinds[n][p] = DARK; });
  }
  const raw = kinds.map((kind, n) => {
    // Lines are not the opening: a spot counts when all round it is the opening too.
    const solid = (p: number) => kind[p] && kind[p - 1] && kind[p + 1] && kind[p - W] && kind[p + W] && kind[p - 2] && kind[p + 2] && kind[p - 2 * W] && kind[p + 2 * W];
    let dark = 0, teeth = 0, tongue = 0, x0 = W, x1 = -1, y0 = H, y1 = -1;
    const tops = new Int32Array(W).fill(-1), long = new Int32Array(W);
    let last = [0, 0];
    for (let y = 2; y < H - 2; y += 1) {
      let from = -1, to = -1;
      for (let x = 2; x < W - 2; x += 1) {
        const p = y * W + x;
        if (kind[p] === PINK || !solid(p)) continue;
        if (from < 0) from = x;
        to = x;
        if (kind[p] === DARK) dark += 1; else teeth += 1;
      }
      if (from < 0) continue;
      // The tongue is between them; lips are round them. (A tongue can fill the whole width: then the rows above say how wide.)
      const pink = (row: number, x: number) => { if (kind[row * W + x] === PINK) { tongue += 1; long[x] += 1; if (tops[x] < 0) tops[x] = row; } };
      if (y1 >= 0) for (let row = y1 + 1; row < y; row += 1) for (let x = Math.max(last[0], from); x <= Math.min(last[1], to); x += 1) pink(row, x);
      for (let x = from; x <= to; x += 1) pink(y, x);
      last = [from, to];
      if (from < x0) x0 = from; if (to > x1) x1 = to; if (y < y0) y0 = y; y1 = y;
    }
    let columns = 0, touching = 0;
    const reach = Math.max(4, Math.round(W / 36));
    for (let x = 0; x < W; x += 1) if (tops[x] >= 0) { columns += 1; for (let y = tops[x]; y >= Math.max(0, tops[x] - reach); y -= 1) if (kind[y * W + x] === WHITE) { touching += 1; break; } }
    return { empty: inks[n].ink <= size / 500, dark, teeth, tongue, area: dark + teeth + tongue, thin: kind.reduce((n, one) => n + (one === WHITE ? 1 : 0), 0), w: x1 < 0 ? 0 : x1 - x0 + 1, h: y1 < 0 ? 0 : y1 - y0 + 1, up: columns ? touching / columns : 0, tall: y1 < 0 ? 0 : Math.max(...long) / (y1 - y0 + 1) };
  });
  const most = Math.max(1, ...raw.map((one) => one.area)), wide = Math.max(1, ...raw.map((one) => one.w)), tall = Math.max(1, ...raw.map((one) => one.h));
  return raw.map((one) => ({ empty: one.empty, dark: one.dark / most, teeth: one.teeth / most, tongue: one.tongue / most, area: one.area / most, w: one.w / wide, h: one.h / tall, up: one.up, tall: one.tall, thin: one.thin / most }));
}

/**
 * Which drawing is for which sound, by how they look. `used`: how often the pose itself shows each drawing: a set can hold a happy and an
 * angry row of mouths, and the pose's own are taken. `small`: it is known to be low in
 * the head, so a set with few drawings is taken too. Null: this does not look like a set of mouths (hands, sleeves, eyes).
 */
export function guessMouths(seen: Seen[], used: number[] = [], small = false): MouthChart | null {
  const all = seen.map((one, frame) => ({ ...one, frame, use: used[frame] || 0 })).filter((one) => !one.empty);
  if (all.length < 3) return null;
  // Closed: nothing open, or only the dark line between the lips.
  const shut = all.filter((one) => one.area < 0.006 || (one.teeth < 0.003 && one.tongue < 0.003 && !(one.dark > 0.02 && one.h > 0.4 && one.w < 0.6) && (one.dark < 0.05 || (one.dark < 0.1 && one.w > 0.7)))), open = all.filter((one) => !shut.includes(one));
  // (A tongue lying down is an open mouth: Ah.)
  const tongues = open.filter((one) => one.tongue > 0.03 && (one.tall > 0.45 || one.up > 0.4 || (one.tongue > 0.05 && one.dark < 0.05)));
  const round = open.filter((one) => one.tongue < 0.02 && (one.teeth < one.dark * 0.12 || (one.teeth < one.dark * 0.3 && one.w < 0.75)));
  const plain = open.filter((one) => !tongues.includes(one) && !round.includes(one));
  // Teeth: hardly any dark. When no drawing is quite that, the one with the least.
  let toothy = plain.filter((one) => one.dark < one.area * 0.2);
  if (!toothy.length && plain.length > 1) toothy = plain.filter((one) => one.dark < one.area * 0.32 && !plain.some((other) => other.dark / other.area < one.dark / one.area));
  const wide = plain.filter((one) => !toothy.includes(one));
  // Eyes always have white and black together, and hands have neither. A small set (closed and teeth) could be a hand with paper.
  const mixed = open.some((one) => one.teeth > 0.05 && one.dark + one.tongue > one.area * 0.15);
  if (!shut.length || !toothy.length || (!small && !mixed) || !(small || round.length || (tongues.length && wide.length))) return null;
  type One = (typeof all)[number];
  const top = (list: One[], score: (one: One) => number) => (list.length ? list.reduce((a, b) => (score(b) > score(a) + 1e-6 ? b : a)) : null);
  // The resting mouth is the closed one the pose shows most, else the first. The others are taken near it: a set can hold two rows.
  const rest = top(shut, (one) => one.use)!;
  const best = (list: One[], score: (one: One) => number) => top(list, (one) => score(one) - 0.03 * Math.abs(one.frame - rest.frame) + (one.use ? 0.1 : 0));
  const chart: MouthChart = {};
  const put = (one: One | null | undefined, ...sounds: BuiltIn[]) => { if (one) for (const sound of sounds) if (chart[sound] == null) chart[sound] = one.frame; };
  put(rest, "Neutral");
  // Pressed lips: another closed drawing.
  // (A closed one with a thin line of teeth, where the resting one has none, is the F.)
  const bitten = best(shut.filter((one) => one.thin > 0.004 && one.thin > rest.thin * 4), (one) => one.thin);
  put(best(shut.filter((one) => one !== rest && one !== bitten), () => 0) || rest, "M", "B");
  // Upper teeth on the lip: teeth alone, a low opening.
  const lip = best(toothy.filter((one) => one.h < 0.3), (one) => -one.h) || bitten || best(toothy.filter((one) => one.h < 0.4), (one) => -one.h);
  put(lip, "F");
  let teeth = best(toothy.filter((one) => one !== lip), (one) => one.teeth * 0.3);
  // (A moustache can hide the F mouth: then the low one is this row's teeth.)
  if (lip && (!teeth || Math.abs(teeth.frame - lip.frame) > 6)) teeth = lip;
  put(teeth, "Ee", "S");
  const ah = best(wide, (one) => Math.min(one.dark, 0.3)) || best(tongues, (one) => one.dark);
  put(ah, "Ah");
  const oh = best(round, (one) => one.area);
  put(oh, "Oh");
  // (A smaller round one next to it; one of another row is only the same mouth again.)
  put(round.filter((one) => one !== oh && Math.abs(one.frame - oh!.frame) < 4 && one.area < oh!.area * 0.8)[0] || oh, "W-Oo");
  // The tongue: up in an open mouth for L and R, between the teeth for D and Th.
  const up = best(tongues.some((one) => one !== ah && one.area > 0.8) ? tongues.filter((one) => one !== ah) : tongues, (one) => one.area * 0.5 + Math.min(one.dark, 0.3));
  put(up, "L", "R");
  put(best(tongues.filter((one) => one !== up && (one !== ah || !wide.length && one.dark < 0.15)), (one) => -one.dark) || (up && up.dark < 0.1 ? up : teeth) || up, "Th", "D");
  // Half open.
  put(best(open.filter((one) => one !== lip && one !== ah && !round.includes(one) && !toothy.includes(one) && one.dark + one.tongue > one.area * 0.25), (one) => -Math.abs(one.h - 0.7)) || ah, "Uh");
  return chart;
}
