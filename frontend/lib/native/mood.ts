/**
 * A character's mood (lib/lipsync/mouth.ts MOODS): the talking mouths of a face of the same .fla that is named so ("Happy lypsync 34th",
 * "Angry lypsync front": a head by itself with a set of mouths) shown on this pose's head, and the eyebrows to go with them. One set of
 * mouths does for two moods: excited is happy with the eyebrows up, sad is angry with their inner ends up.
 */
import type { FlaElement, Matrix } from "../fla/xfl";
import type { MouthChart, Mood, MoodFace, MoodBrows } from "../lipsync/mouth";
import { comesAlong, headsOf, inverse, lentMouths, mouthsIn, type Lent } from "./lend";
import { boxIn, boxOf, browsOf, mul, type Rig } from "./talk";

type Kind = "happy" | "excited" | "angry" | "sad";
const WORDS: Record<Kind, RegExp> = { happy: /(^| )(happy|smil\w*|joy\w*|khush)( |$)/, excited: /(^| )excit\w*( |$)/, angry: /(^| )(angry|anger|gussa)( |$)/, sad: /(^| )(sad|dukhi)( |$)/ };
/** By which faces each mood is shown, the best first. `plain`: with the eyebrows of a calm face, turned (degrees, inner ends up) and moved up (part of the head's height). */
const RECIPES: Array<{ mood: Mood; by: Array<{ kind: Kind; plain?: boolean; turn: number; up: number }>; more: { turn: number; up: number } }> = [
  { mood: "Happy", by: [{ kind: "happy", turn: 0, up: 0 }, { kind: "excited", turn: 0, up: 0 }], more: { turn: 0, up: 0.02 } },
  { mood: "Excited", by: [{ kind: "excited", turn: 0, up: 0 }, { kind: "happy", turn: 0, up: 0.028 }], more: { turn: 0, up: 0.028 } },
  { mood: "Angry", by: [{ kind: "angry", turn: 0, up: 0 }, { kind: "sad", plain: true, turn: -15, up: -0.01 }], more: { turn: -12, up: 0 } },
  { mood: "Sad", by: [{ kind: "sad", turn: 0, up: 0 }, { kind: "angry", plain: true, turn: 15, up: 0.01 }], more: { turn: 15, up: 0.01 } },
];

/** A head with what it has itself. */
const own = (head: string, at: string): MoodBrows => ({ head, at, from: head, fromAt: at, map: [1, 0, 0, 1, 0, 0], by: { from: head, fromAt: at, map: [1, 0, 0, 1, 0, 0] } });

/** Which mood faces the file has. `names`: every symbol with the name its pose goes by. Only heads by themselves: a whole figure called "Angry" is a pose. */
function moodHeads(rig: Rig, names: Iterable<[string, string]>, chartOf: (item: string) => MouthChart | null): Record<Kind, string[]> {
  const out: Record<Kind, string[]> = { happy: [], excited: [], angry: [], sad: [] };
  for (const [item, name] of names) {
    const words = name.split("/").pop()!.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^\p{L}\p{M}]+/gu, " ").trim();
    const kind = (Object.keys(WORDS) as Kind[]).find((one) => WORDS[one].test(words));
    if (!kind || out[kind].includes(item)) continue;
    const whole = boxOf(rig, { k: "instance", item, symbolType: "graphic", m: [1, 0, 0, 1, 0, 0], first: 0 } as unknown as FlaElement);
    const low = (el: FlaElement) => { const b = boxOf(rig, el); return Boolean(whole && b && (b.y0 + b.y1) / 2 > whole.y0 + 0.5 * (whole.y1 - whole.y0)); };
    if (mouthsIn(rig, item).some((one) => low(one.el) && chartOf(one.mouth))) out[kind].push(item);
  }
  return out;
}

export function moodFaces(rig: Rig, root: string, names: Iterable<[string, string]>, chartOf: (item: string) => MouthChart | null): Partial<Record<Mood, MoodFace>> {
  const heads = moodHeads(rig, names, chartOf), mine = headsOf(rig, root);
  /** On each head of this pose, the face of a kind: its mouths, and where its eyebrows are. */
  type On = { charts: MoodFace["charts"]; lent: MoodFace["lent"]; brows: MoodBrows };
  const found = new Map<Kind, Map<string, On>>();
  const of = (kind: Kind) => {
    let on = found.get(kind);
    if (on) return on;
    found.set(kind, (on = new Map()));
    // The pose is this face itself.
    for (const head of mine) if (heads[kind].includes(head)) for (const { mouth } of mouthsIn(rig, head)) {
      const chart = on.has(head) ? null : chartOf(mouth);
      if (chart) on.set(head, { charts: { [mouth]: chart }, lent: {}, brows: own(head, mouth) });
    }
    const lent = lentMouths(rig, root, heads[kind], chartOf), first = lent.filter((one): one is Lent & Required<Pick<Lent, "from" | "map">> => Boolean(one.from && one.map) && !on!.has(one.head));
    for (const one of first) if (!on.has(one.head)) on.set(one.head, {
      charts: { [one.mouth]: one.chart },
      lent: Object.fromEntries(lent.filter((other) => other.head === one.head).map(({ holder, item, mouth, m }) => [holder, { item, mouth, m }])),
      brows: { head: one.head, at: one.holder, from: one.from, fromAt: one.mouth, map: one.map, by: { from: one.from, fromAt: one.mouth, map: one.map } },
    });
    return on;
  };
  const out: Partial<Record<Mood, MoodFace>> = {};
  for (const { mood, by, more } of RECIPES) for (const { kind, plain, turn, up } of by) {
    const on = of(kind);
    if (!on.size) continue;
    const calm = plain ? of("happy") : null;
    out[mood] = {
      charts: Object.assign({}, ...[...on.values()].map((one) => one.charts)), lent: Object.assign({}, ...[...on.values()].map((one) => one.lent)), turn, up, more,
      // (No calm face in the file: the pose's own eyebrows are turned.)
      brows: [...on.values()].map(({ brows }) => { const from = calm?.get(brows.head)?.brows; return !plain ? brows : from ? { ...brows, from: from.from, fromAt: from.fromAt, map: from.map } : { ...own(brows.head, brows.at), by: brows.by }; }),
    };
    break;
  }
  return out;
}

/** What is drawn in place of an eyebrow (or a piece of the face): `el` (none: the eyebrow itself), under `m`. */
export type Swapped = Map<FlaElement, Array<{ el?: FlaElement; m: Matrix }>>;
/** The mood's eyebrows on this pose, by the pose's own ones, and what else comes with its mouths. */
export function moodBrows(rig: Rig, { faces, turn, up }: { faces: MoodBrows[]; turn: number; up: number }): Swapped {
  const out: Swapped = new Map();
  for (const { head, at, from, fromAt, map, by } of faces) {
    if (by.from !== head) for (const { el, out: gone } of comesAlong(rig, head, at, by)) {
      const first = gone[0], frames = (rig.timelineOf(head)?.layers || []).filter((layer) => layer.frames.some((key) => key.elements.some((one) => gone.includes(one))));
      // (On the other keyframes of its layer too.)
      for (const layer of frames) for (const key of layer.frames) key.elements.forEach((one, i) => {
        const like = gone.includes(one) ? one : layer.frames.map((other) => other.elements[i]).find((other) => gone.includes(other));
        if (like && !out.has(one)) out.set(one, like === first ? [{ el, m: by.map }] : []);
      });
    }
    const ours = browsOf(rig, head, [at]);
    if (!ours?.brows.length) continue;
    const middle = (ours.face.x0 + ours.face.x1) / 2, byX = <T extends { box: { x0: number } }>(list: T[]) => [...list].sort((a, b) => a.box.x0 - b.box.x0);
    /** Turned round its own middle, the left one the other way than the right one. */
    const placed = (box: { x0: number; y0: number; x1: number; y1: number }, i: number, count: number): Matrix => {
      const x = (box.x0 + box.x1) / 2, y = (box.y0 + box.y1) / 2, left = count > 1 ? i < count / 2 : x < middle;
      const a = ((left ? -turn : turn) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      return [c, s, -s, c, x - c * x + s * y, y - s * x - c * y - up * ours.tall];
    };
    const own = byX(ours.brows), theirs = from === head ? null : byX((browsOf(rig, from, [fromAt])?.brows || []).map((one) => ({ ...one, box: boxIn(map, one.box) })));
    own.forEach((brow, i) => {
      const back = inverse(brow.m);
      if (!back) return;
      if (!theirs?.length) { for (const el of [brow.el, ...brow.others]) out.set(el, [{ m: mul(back, mul(placed(brow.box, i, own.length), brow.m)) }]); return; }
      // As many as here: each in place of its own; else all of them at the first.
      const now = theirs.map((one, k) => ({ el: one.el, m: mul(back, mul(placed(one.box, k, theirs.length), mul(map, one.m))) })).filter((_, k) => (theirs.length === own.length ? k === i : !i));
      for (const el of [brow.el, ...brow.others]) out.set(el, now);
    });
  }
  return out;
}
