/**
 * Scene setup and Auto place (2026-12-31): what is set up once for a background and for a character, and where Auto place puts them.
 * Pure (no browser, no React): the server cleans saved setups with it (lib/server/memory.ts; backend/projects/memory.py mirrors the cleaning).
 */
export type Faces = "left" | "front" | "right";
export type PoseKind = "standing" | "sitting" | "walking" | "face";
/** `size`: how tall the pose's whole drawing is, in % of the character standing. */
export type PoseSetup = { faces: Faces; kind: PoseKind; size: number };
/** `height`: % of an adult. `flip`: may be mirrored to face the others. `poses`: by the pose's id; only those looked at or changed. */
export type CharacterSetup = { name: string; height: number; flip: boolean; poses: Record<string, PoseSetup> };
/** A grey adult on the picture: its feet (x, y) and height, all in fractions of the picture (x of its width; y and h of its height). */
export type Guide = { x: number; y: number; h: number };
export type Spot = { id: string; name: string; x: number; y: number };
export type BackgroundSetup = { name: string; back: Guide; front: Guide; spots: Spot[] };
/** What is remembered for everyone: by background picture address, and by character id. */
export type SmartMemory = { backgrounds: Record<string, BackgroundSetup>; characters: Record<string, CharacterSetup> };

export const emptySmart = (): SmartMemory => ({ backgrounds: {}, characters: {} });
export const MAX_SETUPS = 1000;
export const MAX_POSES = 400;
export const MAX_SPOTS = 30;

export const newBackgroundSetup = (name: string): BackgroundSetup => ({
  name, back: { x: 0.32, y: 0.66, h: 0.34 }, front: { x: 0.68, y: 0.92, h: 0.56 },
  spots: [{ id: "left", name: "Left", x: 0.25, y: 0.86 }, { id: "centre", name: "Centre", x: 0.5, y: 0.82 }, { id: "right", name: "Right", x: 0.75, y: 0.86 }],
});

const num = (value: unknown, lo: number, hi: number) => (typeof value === "number" && Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : null);
const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const record = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

function cleanGuide(value: unknown): Guide | null {
  const one = record(value);
  const x = num(one?.x, -0.5, 1.5), y = num(one?.y, -0.5, 1.5), h = num(one?.h, 0.02, 3);
  return x === null || y === null || h === null ? null : { x, y, h };
}

/** A background's setup as it may be kept, or null. */
export function cleanBackground(value: unknown): BackgroundSetup | null {
  const one = record(value);
  const back = cleanGuide(one?.back), front = cleanGuide(one?.front);
  if (!one || !back || !front || !Array.isArray(one.spots)) return null;
  const spots = one.spots.slice(0, MAX_SPOTS).map((raw) => {
    const spot = record(raw);
    const id = str(spot?.id, 40), x = num(spot?.x, 0, 1), y = num(spot?.y, 0, 1);
    return id && x !== null && y !== null ? { id, name: str(spot?.name, 40) || "Spot", x, y } : null;
  });
  if (spots.some((spot) => !spot)) return null;
  return { name: str(one.name, 80) || "Background", back, front, spots: spots as Spot[] };
}

/** A character's setup as it may be kept, or null. */
export function cleanCharacter(value: unknown): CharacterSetup | null {
  const one = record(value);
  const height = num(one?.height, 10, 300), poses = record(one?.poses);
  if (!one || height === null || !poses) return null;
  const kept: Record<string, PoseSetup> = {};
  for (const [id, raw] of Object.entries(poses).slice(0, MAX_POSES)) {
    const pose = record(raw);
    const faces = pose?.faces === "left" || pose?.faces === "right" || pose?.faces === "front" ? pose.faces : null;
    const kind = pose?.kind === "standing" || pose?.kind === "sitting" || pose?.kind === "walking" || pose?.kind === "face" ? pose.kind : null;
    const size = num(pose?.size, 10, 200);
    if (!faces || !kind || size === null) return null;
    kept[id.slice(0, 200)] = { faces, kind, size };
  }
  return { name: str(one.name, 80), height, flip: one.flip !== false, poses: kept };
}

// ---------------------------------------------------------------- guesses

/** A pose as measured: `units`: its drawn height in the .fla's own units (standing poses of one character match); null when unknown. */
export type Measured = { id: string; name: string; units: number | null };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

function guessKind(name: string, units: number | null, usual: number): PoseKind {
  if (/l[iy]p[\s_-]*sync/i.test(name) || (units != null && usual > 0 && units < usual * 0.35)) return "face";
  if (/walk|\brun/i.test(name)) return "walking";
  if (/\bsit|writ|read|eat|food|worship/i.test(name)) return "sitting";
  return "standing";
}

/** What each pose is taken to be until the user says otherwise, from its name and its drawn height. Faces: the studio draws its
 *  three-quarter and side poses facing left, so only a pose called "Front" is taken to face front. */
export function guessPoses(poses: Measured[]): Record<string, PoseSetup> {
  const usual = median(poses.flatMap((pose) => (pose.units ? [pose.units] : [])));
  const kinds = poses.map((pose) => guessKind(pose.name, pose.units, usual));
  const standing = median(poses.flatMap((pose, i) => (kinds[i] === "standing" && pose.units ? [pose.units] : [])));
  return Object.fromEntries(poses.map((pose, i) => {
    const kind = kinds[i];
    const share = kind === "sitting" && pose.units && standing ? pose.units / standing : 0;
    const size = kind === "walking" ? 97 : kind === "sitting" ? (share >= 0.4 && share <= 0.75 ? Math.round(share * 100) : 70) : 100;
    return [pose.id, { faces: (/front/i.test(pose.name) ? "front" : "left") as Faces, kind, size }];
  }));
}

/** The pose Auto place offers first: talking, else any standing one. */
export function defaultPose(poses: { id: string; name: string }[], setups: Record<string, PoseSetup>): string {
  const usable = poses.filter((pose) => setups[pose.id]?.kind !== "face");
  const standing = usable.filter((pose) => setups[pose.id]?.kind === "standing");
  return (standing.find((pose) => /talk/i.test(pose.name)) || standing[0] || usable[0] || poses[0])?.id || "";
}

// ---------------------------------------------------------------- placing

/** The order spots are filled in when none is chosen: spread from left to right. */
export function usualSpots(spots: Spot[], count: number): Spot[] {
  const across = [...spots].sort((a, b) => a.x - b.x);
  if (count <= 1) return [across[Math.floor((across.length - 1) / 2)]];
  return Array.from({ length: count }, (_, i) => across[Math.round((i * (across.length - 1)) / (count - 1))]);
}

/** The background picture where it is on the stage, in stage px. */
export type PictureBox = { left: number; top: number; width: number; height: number };
export type PlaceCharacter = {
  height: number; flip: boolean; pose: PoseSetup;
  /** The pose's drawing in its player's box (0..1), and that box's size. */
  ink: { x0: number; y0: number; x1: number; y1: number }; sourceWidth: number; sourceHeight: number;
  spot: Spot;
};
export type Placed = { x: number; y: number; scale: number; flipX: boolean };

/** An adult's height in stage px with the feet at `y` (a fraction of the picture): between the two grey adults, and past them. */
export function adultHeight(setup: BackgroundSetup, y: number, picture: PictureBox): number {
  const { back, front } = setup;
  const span = front.y - back.y;
  const t = Math.abs(span) < 0.01 ? 0.5 : (y - back.y) / span;
  const h = back.h + (front.h - back.h) * t;
  return Math.max(Math.min(back.h, front.h) * 0.4, h) * picture.height;
}

/**
 * Where each character goes: feet on its spot, as tall as an adult there × its height × the pose's size, and mirrored (if allowed) to
 * face the others. In the order given.
 */
export function placeCharacters(setup: BackgroundSetup, picture: PictureBox, characters: PlaceCharacter[]): Placed[] {
  const middle = characters.length ? characters.reduce((sum, one) => sum + one.spot.x, 0) / characters.length : 0.5;
  return characters.map((one) => {
    const { spot } = one;
    // Towards the others; alone (or in the very middle), towards the middle of the picture.
    const towards = characters.length > 1 && Math.abs(spot.x - middle) > 0.005 ? middle : 0.5;
    const want: Faces = Math.abs(towards - spot.x) <= 0.005 ? "front" : towards > spot.x ? "right" : "left";
    const flipX = one.flip && want !== "front" && one.pose.faces !== "front" && one.pose.faces !== want;
    return standAt(setup, picture, one, picture.left + spot.x * picture.width, spot.y, flipX);
  });
}
/** A character with the middle of its drawing at `x` (stage px) and its feet at `y` (a fraction of the picture). */
function standAt(setup: BackgroundSetup, picture: PictureBox, { ink, sourceWidth: w, sourceHeight: h, height, pose }: PlaceCharacter, x: number, y: number, flipX: boolean): Placed {
  const scale = (adultHeight(setup, y, picture) * (height / 100) * (pose.size / 100)) / Math.max(1, (ink.y1 - ink.y0) * h), off = ((ink.x0 + ink.x1) / 2 - 0.5) * w * scale;
  return { x: x - (flipX ? -off : off), y: picture.top + y * picture.height - (ink.y1 - 0.5) * h * scale, scale, flipX };
}

/** How a pose walks (lib/smart/walk measures it). `speed`: character heights a second along the picture, `down`: and down it (nearer); `to`: the
 *  way it walks as drawn; `rest`: the moment (ms) its feet are closest together, to stand on. */
export type Walk = { speed: number; down: number; to: "left" | "right"; rest: number };
export type Side = "left" | "right";
/**
 * Walking in from outside the stage to the spot, or from the spot out: as fast as the pose's feet go, so they do not slide. `side`: where it comes
 * from or goes to (none: the nearer one). A character that may not be mirrored walks only the way it is drawn. `out` stands off the stage, `on` on the spot.
 */
export function walkPath(setup: BackgroundSetup, picture: PictureBox, stage: { width: number }, one: PlaceCharacter, walk: Walk, way: "in" | "out", side?: Side): { out: Placed; on: Placed; seconds: number; side: Side } {
  const other = (a: Side): Side => (a === "left" ? "right" : "left"), x = picture.left + one.spot.x * picture.width;
  const from: Side = !one.flip ? (way === "in" ? other(walk.to) : walk.to) : side || (x < stage.width / 2 ? "left" : "right");
  const flipX = one.flip && walk.to !== (way === "in" ? other(from) : from);
  const tall = adultHeight(setup, one.spot.y, picture) * (one.height / 100) * (one.pose.size / 100);
  // (Arms and legs swing wider than on the first drawing.)
  const half = ((one.ink.x1 - one.ink.x0) * one.sourceWidth * tall) / Math.max(1, (one.ink.y1 - one.ink.y0) * one.sourceHeight) * 0.8;
  const reach = (y: number) => half * (adultHeight(setup, y, picture) / adultHeight(setup, one.spot.y, picture));
  const edge = (y: number) => (from === "left" ? -reach(y) : stage.width + reach(y));
  const seconds = Math.max(0.3, Math.abs(edge(one.spot.y) - x) / (walk.speed * tall));
  // On the floor between the two grey adults.
  const fall = (walk.down * tall * seconds) / picture.height, low = Math.max(setup.front.y, setup.back.y, one.spot.y), high = Math.min(setup.back.y, setup.front.y, one.spot.y);
  let y = Math.max(high, Math.min(low, one.spot.y + (way === "in" ? -fall : fall)));
  // (A few steps do not make anyone much larger or smaller, however steep the floor was set up.)
  const grown = () => adultHeight(setup, y, picture) / adultHeight(setup, one.spot.y, picture);
  for (let i = 0; i < 40 && (grown() < 0.85 || grown() > 1.18); i += 1) y = one.spot.y + (y - one.spot.y) * 0.9;
  return { out: standAt(setup, picture, one, edge(y), y, flipX), on: standAt(setup, picture, one, x, one.spot.y, flipX), seconds, side: from };
}
