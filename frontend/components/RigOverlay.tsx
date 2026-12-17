"use client";

/**
 * Rigging mode (Auto rig): over the open pose, a name tag with an arrow for each of its parts. A click on a tag (or on the part) names it;
 * the number on a tag is how many symbols are inside that part, and opens it. After the user's "Auto rig" design.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useEscClose } from "../lib/escClose";
import { provideSuggestions } from "./SpellAssist";

/** The character's poses, one after another in rigging mode (Previous / Next). */
export type RigWalk = { index: number; count: number; /** The open pose's parts without a name. */ left: number; busy?: boolean; onStep: (by: 1 | -1) => void };
/** One pose in Scan library's list: its parts, how many have a name once the names are given, and how many names are given in all. */
export type RigScanRow = { id: string; name: string; parts: number; named: number; added: number; note?: string };
/** Scan library: the open pose's names for the same parts of the character's other poses. Nothing is given before Apply. */
export type RigScan = { busy: boolean; from: string; rows: RigScanRow[] | null; done: { names: number; poses: number } | null; onScan: () => void; onApply: () => void; onCancel: () => void; onUndo: () => void };

export type RigTag = {
  key: string;
  /** With the code, as the tag shows it; `base` is what is typed over. */
  name: string; base: string;
  /** How many symbols are inside. */
  inside: number;
  /** Where the arrow points, on the stage (CSS pixels). */
  x: number; y: number;
  /** It has a name given in Auto rig (darker); some part inside it has one (the badge turns green). */
  named?: boolean; innerNamed?: boolean;
  /** Where the part is, in its symbol (for tests). */
  box?: string;
};

const TAG_H = 27, GAP = 8, TOP = 62, EDGE = 12, REACH = 54;
let measure: CanvasRenderingContext2D | null = null;
const widthOf = (text: string) => {
  measure ||= document.createElement("canvas").getContext("2d");
  if (!measure) return text.length * 7 + 34;
  measure.font = "400 12px system-ui, sans-serif";
  return Math.max(80, Math.ceil(measure.measureText(text).width) + 34);
};

type Placed = RigTag & { left: number; top: number; width: number; side: "l" | "r" };
/** The tags in two columns beside the pose, each as near its part's height as the others allow. */
function layOut(tags: RigTag[], pose: { x0: number; x1: number }, w: number, topL: number, bottom: number): Placed[] {
  const mid = (pose.x0 + pose.x1) / 2, near = (pose.x1 - pose.x0) * 0.08;
  const sides: Record<"l" | "r", RigTag[]> = { l: tags.filter((t) => t.x < mid - near), r: tags.filter((t) => t.x > mid + near) };
  for (const tag of tags.filter((t) => Math.abs(t.x - mid) <= near).sort((a, b) => a.y - b.y)) sides[sides.l.length < sides.r.length ? "l" : "r"].push(tag);
  const out: Placed[] = [];
  for (const side of ["l", "r"] as const) {
    const column = [...sides[side]].sort((a, b) => a.y - b.y);
    const top0 = side === "l" ? topL : TOP, room = Math.max(TAG_H, bottom - top0);
    const step = Math.min(TAG_H + GAP, room / Math.max(1, column.length));
    const tops = column.map((tag) => tag.y - TAG_H / 2);
    for (let i = 0; i < tops.length; i += 1) tops[i] = Math.max(i ? tops[i - 1] + step : top0, tops[i]);
    for (let i = tops.length - 1; i >= 0; i -= 1) tops[i] = Math.max(top0 + i * step, Math.min(i === tops.length - 1 ? bottom - TAG_H : tops[i + 1] - step, tops[i]));
    column.forEach((tag, i) => {
      const width = widthOf(tag.name);
      const left = side === "l" ? Math.max(EDGE, Math.min(pose.x0 - REACH - width, w - EDGE - width)) : Math.min(w - EDGE - width, Math.max(pose.x1 + REACH, EDGE));
      out.push({ ...tag, left, top: tops[i], width, side });
    });
  }
  return out;
}

/** A branch: the tags of the symbols inside one part, beside the pose on that part's side, each on a line from the part's number. */
type Twig = Placed & { /** Its line: from the number, along the trunk, down to the tag. */ path: string };
const TWIG_MAX = 170, TWIG_PITCH = 50, LEAN = 0.46;
function layBranch(tags: RigTag[], from: Placed, all: Placed[], pose: { x0: number; x1: number }, w: number, top0: number, bottom: number): { twigs: Twig[]; /** They lie over the tags of that side (no room beside them). */ over: boolean } {
  if (!tags.length) return { twigs: [], over: false };
  // Worked out as for the right side; the left is its mirror image.
  const left = from.side === "l", flip = (x: number) => (left ? w - x : x);
  const list = [...tags].sort((a, b) => a.y - b.y), n = list.length;
  const widths = list.map((tag) => Math.min(TWIG_MAX, widthOf(tag.name)));
  const badge = { x: flip(left ? from.left + 8 : from.left + from.width - 8), y: from.top };
  const side = Math.max(...all.filter((tag) => tag.side === from.side).map((tag) => flip(left ? tag.left : tag.left + tag.width)));
  const near = flip(left ? pose.x0 : pose.x1) + 10;
  const widest = (column: number, cols: number) => Math.max(0, ...widths.filter((_, i) => i % cols === column));
  const tall = bottom - top0 - 29 - TAG_H, right = w - EDGE;
  const fits = (step: number) => (n - 1) * step <= tall;
  // One column for a few; for many two, staggered: side by side, or (less room) the second only part of the way out, the rows then clear
  // of each other. With no room for either beside the tags of that side, over them (never over the character).
  const CLEAR = TAG_H + 4, beside = side + 16;
  let x0 = beside, shift = 0, step = TWIG_PITCH, many = 2, cut = false;
  // Too many for a row each: the names are cut short ("…") so that two columns fit side by side, a row of each in turn; three when even
  // that is too tall (a small window).
  const cutShort = () => {
    cut = true;
    many = (n - 1) * (CLEAR / 2) <= tall || right - near < 3 * 70 + 12 ? 2 : 3;
    const cap = Math.floor((right - near - 6 * (many - 1)) / many);
    for (let i = 0; i < n; i += 1) widths[i] = Math.min(widths[i], cap);
    x0 = near; shift = Math.max(...widths) + 6;
    step = Math.max(CLEAR / many, Math.min(TWIG_PITCH / 2, tall / (n - 1)));
  };
  if (n <= 4 && fits(CLEAR)) {
    x0 = Math.max(near, Math.min(beside, right - widest(0, 1)));
    step = Math.min(TWIG_PITCH, tall / Math.max(1, n - 1));
  } else {
    const one = widest(0, 2), two = widest(1, 2), full = one + 6;
    const spare = right - two - beside;
    if (spare >= full && right - one >= beside) { shift = full; step = Math.min(TWIG_PITCH / 2, tall / (n - 1)); }
    else if (spare >= 40 && right - one >= beside && fits(CLEAR)) { shift = spare; step = CLEAR; }
    else if (fits(CLEAR) || right - near < 2 * 80 + 6) {
      x0 = Math.max(near, right - two - full);
      shift = Math.max(0, Math.min(full, right - two - x0));
      step = Math.min(shift >= full ? TWIG_PITCH / 2 : CLEAR, tall / (n - 1));
    } else cutShort();
  }
  // The trunk leaves at the number; from higher up when the tags would not fit below it.
  // Laid over the tags of that side, they leave the open part's own tag (and its number) clear: the rows after it move down past it, and
  // the trunk up if they then run out of room.
  const own = { x0: left ? w - from.left - from.width : from.left, x1: left ? w - from.left : from.left + from.width, y0: from.top - 12, y1: from.top + TAG_H + 2 };
  let cols = 1;
  const lay = (trunk: number) => {
    let past = 0;
    return list.map((tag, i) => {
      const x = x0 + (i % cols) * shift;
      let top = trunk + 29 + i * step + past;
      if (x < own.x1 && x + widths[i] > own.x0 && top < own.y1 && top + TAG_H > own.y0) { past += own.y1 - top; top = own.y1; }
      return { tag, x, width: widths[i], top, end: x + widths[i] / 2 };
    });
  };
  const place = () => {
    cols = shift ? many : 1;
    let trunk = Math.max(top0, Math.min(badge.y, bottom - (29 + (n - 1) * step + TAG_H))), spots = lay(trunk);
    const below = spots[n - 1].top + TAG_H - bottom;
    if (below > 0) { trunk = Math.max(top0, trunk - below); spots = lay(trunk); }
    // Still too low: the rows close up (side by side columns: a row of each column in turn, so a share of the room is enough).
    // (Again while it helps: moving past the open part's tag can take back some of what was gained.)
    const least = shift >= Math.max(...widths) + 6 ? CLEAR / cols : CLEAR;
    for (let k = 0; k < 4 && n > 1 && step > least; k += 1) {
      const still = spots[n - 1].top + TAG_H - bottom;
      if (still <= 0.5) break;
      step = Math.max(least, step - still / (n - 1));
      spots = lay(trunk);
    }
    // No room below the open part's tag (one low down): all of them above it.
    const high = own.y0 - 2 - (29 + (n - 1) * step + TAG_H);
    if (spots[n - 1].top + TAG_H > bottom + 0.5 && high >= top0) { trunk = high; spots = lay(trunk); }
    return { trunk, spots };
  };
  let { trunk, spots } = place();
  // And when even that does not fit: the names cut short, side by side.
  if (!cut && n > 1 && spots[n - 1].top + TAG_H > bottom + 0.5 && right - near >= 2 * 70 + 6) { cutShort(); ({ trunk, spots } = place()); }
  const start = Math.abs(trunk - badge.y) > 1 ? badge.x + Math.min(24, Math.abs(badge.y - trunk) * LEAN) : badge.x;
  // All the lines lean the same way, as much as leaves the first of them clear of the number.
  const lean = Math.max(0, Math.min(LEAN, ...spots.map((at) => (at.end - start - 12) / (at.top - trunk))));
  const twigs = spots.map(({ tag, x, width, top, end }) => {
    const path = [[badge.x, badge.y], [start, trunk], [end - (top - trunk) * lean, trunk], [end, top]].map(([px, py], k) => `${k ? "L" : "M"}${flip(px).toFixed(1)} ${py.toFixed(1)}`).join("");
    return { ...tag, left: left ? w - x - width : x, top, width, side: from.side, path };
  });
  return { twigs, over: x0 < side + 4 };
}

export default function RigOverlay({ width, height, pose, tags, title, level, selected, asking, unused, removed, autoNamed, moveAsk, moved, onSelect, onHover, onRename, onOpen, onAuto, onAutoName, onTitle, onExit, outline, outlineKey, walk, scan, branches, matched, onBranch, suggestNames }: {
  width: number; height: number;
  /** The pose's left and right on the stage (CSS pixels). */
  pose: { x0: number; x1: number };
  tags: RigTag[];
  title: string;
  /** The part stepped into (its name), if any. */
  level?: string;
  selected: string | null;
  /** Not sure which part is the other side: asks. */
  asking: { key: string; name: string; question?: string; /** It is a symbol of the open branch (outlined in blue). */ blue?: boolean; onAnswer: (yes: boolean) => void } | null;
  /** Symbols the pose does not use: take them out of its Library? */
  unused: { count: number; pose: string; onAnswer: (remove: boolean) => void } | null;
  /** Symbols taken out of the pose's Library earlier: they can be put back. */
  removed: { count: number; onPutBack: () => void } | null;
  /** What Auto name just did: it can be undone. */
  autoNamed: { named: number; left: number; onUndo: () => void } | null;
  onAutoName: () => void;
  /** Not for a character drawn in CB Studio (it has no other poses). */
  walk?: RigWalk | null;
  scan?: RigScan | null;
  /** Parts inside other parts that should be parts of their own: move them up (one click for all)? */
  moveAsk: { list: Array<{ name: string; from: string }>; busy: boolean; onAnswer: (yes: boolean) => void } | null;
  /** Parts just moved up: they can be put back. */
  moved: { text: string; onPutBack: () => void } | null;
  onSelect: (key: string | null) => void;
  onHover: (key: string | null) => void;
  /** Answers a message when the name cannot be used. */
  onRename: (key: string, name: string) => string | null;
  /** Goes inside a part. */
  onOpen: (key: string) => void;
  /** The part whose inner symbols are shown as a branch (`key`: its tag), and their tags; and the same part on the other side of the body.
   *  Without onBranch a number goes inside at once. */
  branches?: Array<{ key: string; tags: RigTag[] }>;
  /** The tag that is the same symbol on the other side as the one selected or pointed at. */
  matched?: string | null;
  /** Names to offer in the name box of the tag `key` (of parts that look like it, lib/nameMemory), containing `typed` ("" right after it opens). */
  suggestNames?: (key: string, typed: string) => string[];
  onBranch?: (key: string) => void;
  onAuto: () => void;
  onTitle: () => void;
  onExit: () => void;
  /** Draws the yellow outline of the part being named. */
  outline: (canvas: HTMLCanvasElement) => void;
  outlineKey: string;
}) {
  // The row of buttons at the bottom (two lines in a small window): the tags stay above it.
  // The left ones also stay below the pills at the top when those take a second line.
  const foot = useRef<HTMLDivElement>(null), pills = useRef<HTMLDivElement>(null);
  const [footH, setFootH] = useState(52), [topL, setTopL] = useState(TOP);
  useLayoutEffect(() => {
    const row = foot.current, head = pills.current;
    if (!row || !head) return;
    const read = () => { setFootH(row.offsetHeight + 24); document.documentElement.style.setProperty("--cb-rig-foot", `${row.offsetHeight + 24}px`); setTopL(Math.max(TOP, Math.min(TOP + 80, head.offsetHeight + 24))); };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(row);
    watch.observe(head);
    return () => { watch.disconnect(); document.documentElement.style.removeProperty("--cb-rig-foot"); };
  }, []);
  const listed = scan?.rows || null, giving = listed?.reduce((sum, row) => sum + row.added, 0) || 0;
  useEscClose(Boolean(listed), () => scan?.onCancel());
  const placed = useMemo(() => layOut(tags, pose, width, topL, height - footH), [tags, pose, width, height, topL, footH]);
  // The branches, each beside its part; two on one side of the pose (seen from the side) share the height.
  const laid = useMemo(() => {
    const bottom = height - footH;
    const open = (branches || []).flatMap(({ key, tags: inner }) => { const from = placed.find((tag) => tag.key === key); return from ? [{ from, inner }] : []; }).sort((a, b) => a.from.top - b.from.top);
    const together = open.length === 2 && open[0].from.side === open[1].from.side;
    const top0 = open[0]?.from.side === "l" ? topL : TOP;
    const cut = together ? top0 + (bottom - top0) * ((open[0].inner.length + 1) / (open[0].inner.length + open[1].inner.length + 2)) : 0;
    return open.map(({ from, inner }, n) => ({ side: from.side, ...layBranch(inner, from, placed, pose, width, together && n === 1 ? cut : from.side === "l" ? topL : TOP, together && n === 0 ? cut - 4 : bottom) }));
  }, [branches, placed, pose, width, height, topL, footH]);
  const twigs = laid.flatMap((one) => one.twigs);
  const isOpen = (key: string) => Boolean(branches?.some((one) => one.key === key));
  /** Under a branch (no room beside it): faded. */
  const faded = (tag: Placed) => !isOpen(tag.key) && laid.some((one) => one.over && one.side === tag.side);
  const [hover, setHover] = useState<string | null>(null);
  const inner = branches?.flatMap((one) => one.tags) || [];
  const isTwig = (key: string) => inner.some((tag) => tag.key === key);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const chosen = [...placed, ...twigs].find((tag) => tag.key === selected);
  const opened = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (opened.current === selected) return;
    opened.current = selected;
    setProblem("");
    if (!selected) return;
    setText([...tags, ...inner].find((tag) => tag.key === selected)?.base || "");
    requestAnimationFrame(() => { input.current?.focus({ preventScroll: true }); input.current?.select(); });
  }, [selected, tags, branches]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = (keep: boolean) => {
    if (!chosen) return;
    const name = text.replace(/\s+/g, " ").trim();
    if (keep && name && name !== chosen.base) {
      const wrong = onRename(chosen.key, name);
      if (wrong) { setProblem(wrong); requestAnimationFrame(() => input.current?.focus({ preventScroll: true })); return; }
    }
    onSelect(null);
  };
  const doneRef = useRef(done);
  doneRef.current = done;
  // The name box offers names of parts that look like this one (components/SpellAssist shows them under the spelling).
  const suggestRef = useRef(suggestNames);
  suggestRef.current = suggestNames;
  useEffect(() => {
    const box = input.current;
    if (!selected || !box) return;
    const first = [...tags, ...inner].find((tag) => tag.key === selected)?.base || "";
    provideSuggestions(box, (text) => suggestRef.current?.(selected, text.trim() === first ? "" : text) || []);
    return () => provideSuggestions(box, null);
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // A press anywhere else keeps the name.
  useEffect(() => {
    if (!selected) return;
    const press = (event: PointerEvent) => { if (event.target !== input.current) doneRef.current(true); };
    window.addEventListener("pointerdown", press, true);
    return () => window.removeEventListener("pointerdown", press, true);
  }, [selected]);
  const ring = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ring.current) outline(ring.current); }, [outlineKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const drawTag = (tag: Placed) => (
      <div key={tag.key} className={`cb-rig-tag ${tag.side} ${isTwig(tag.key) ? `twig ${tag.key === matched ? "matched" : ""}` : faded(tag) ? "under" : ""} ${tag.key === selected ? "on" : ""} ${asking?.key === tag.key ? "asked" : ""} ${tag.named ? "named" : ""}`} data-rig-key={tag.key} data-rig-box={tag.box} style={{ left: tag.left, top: tag.top, width: tag.width, height: TAG_H }}
        onPointerEnter={() => { setHover(tag.key); onHover(tag.key); }} onPointerLeave={() => { setHover(null); onHover(null); }}>
        {tag.key === selected
          ? <input ref={input} value={text} aria-label="Part name" spellCheck={false} autoComplete="off" maxLength={80} onChange={(event) => { setText(event.target.value); setProblem(""); }}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter") { event.preventDefault(); done(true); }
                else if (event.key === "Escape") { event.preventDefault(); event.nativeEvent.stopImmediatePropagation(); done(false); }
              }} />
          : <button type="button" className="cb-rig-name" title="Click to name this part" onClick={() => onSelect(tag.key)}>{tag.name}</button>}
        {tag.inside > 0 && <button type="button" className={`cb-rig-badge ${tag.innerNamed ? "named" : ""} ${isOpen(tag.key) ? "open" : ""}`} aria-expanded={onBranch && !isTwig(tag.key) ? isOpen(tag.key) : undefined}
          title={`${tag.inside} ${tag.inside === 1 ? "symbol" : "symbols"} inside: ${!onBranch || isTwig(tag.key) ? "click to open" : isOpen(tag.key) ? "click to close, double-click to go inside" : "click to show, double-click to go inside"}`}
          onClick={(event) => { if (!onBranch || isTwig(tag.key) || event.detail === 2) onOpen(tag.key); else if (event.detail < 2) onBranch(tag.key); }}>{tag.inside}</button>}
        {tag.key === selected && problem && <span className="cb-rig-problem" role="alert">{problem}</span>}
      </div>
  );
  // The line of the tag being named (or pointed at) is black and on top; the others are light grey.
  const blackTwig = (key: string) => key === litTwig || Boolean(litTwig && key === matched);
  const litTwig = [asking?.key, selected, hover].find((key) => key && twigs.some((tag) => tag.key === key));

  return (
    <div className="cb-rig" data-testid="rig-overlay">
      <canvas ref={ring} className="cb-rig-ring" data-testid="rig-outline" aria-hidden="true" />
      <svg className="cb-rig-lines" width={width} height={height} aria-hidden="true">
        <defs><marker id="cb-rig-arrow" viewBox="0 0 10 8" refX="9.5" refY="4" markerWidth="8" markerHeight="6.4" orient="auto-start-reverse"><path d="M0 0L10 4L0 8L2 4Z" fill="#000" /></marker></defs>
        {placed.map((tag) => <line key={tag.key} x1={tag.side === "l" ? tag.left + tag.width : tag.left} y1={tag.top + TAG_H / 2} x2={tag.x} y2={tag.y} stroke="#000" strokeWidth="1" markerEnd="url(#cb-rig-arrow)" opacity={faded(tag) ? 0.2 : undefined} />)}
        <g fill="none" strokeLinejoin="round" data-testid="rig-branch-lines">
          {[...twigs].sort((a, b) => Number(blackTwig(a.key)) - Number(blackTwig(b.key))).map((tag) => <path key={tag.key} d={tag.path} data-rig-line={tag.key} stroke={blackTwig(tag.key) ? "#000" : "#a6a6a6"} strokeWidth={blackTwig(tag.key) ? 1.3 : 1} />)}
        </g>
      </svg>
      {placed.map(drawTag)}
      {twigs.map(drawTag)}
      <div className="cb-rig-pills" ref={pills}>
        <button type="button" className="cb-rig-pill cb-rig-mode" title="Leave rigging mode (Esc)" onClick={onExit}>Rigging mode Activated</button>
        <button type="button" className="cb-rig-pill" title="Change the name code" onClick={onTitle}>{title}</button>
        {level && <span className="cb-rig-pill cb-rig-level">Inside {level} · Esc to go back</span>}
        {unused && (
          <span className="cb-rig-pill cb-rig-ask" role="alertdialog" aria-label="Remove unused symbols?" data-testid="rig-unused">
            <span>{`${unused.pose} does not use ${unused.count} ${unused.count === 1 ? "symbol" : "symbols"} in its Library. Remove ${unused.count === 1 ? "it" : "them"} from this pose's Library? (Other poses and the .fla keep them.)`}</span>
            <button type="button" onClick={() => unused.onAnswer(true)}>Remove</button><button type="button" onClick={() => unused.onAnswer(false)}>Keep</button>
          </span>
        )}
        {moveAsk && (
          <span className="cb-rig-pill cb-rig-ask" role="alertdialog" aria-label="Move parts up?" data-testid="rig-move-ask">
            <span>{`Auto rig found ${moveAsk.list.length === 1 ? "a part" : `${moveAsk.list.length} parts`} inside another part: ${moveAsk.list.map((wish) => `${wish.name} inside ${wish.from}`).join(", ")}. Move ${moveAsk.list.length === 1 ? "it" : "them"} up as ${moveAsk.list.length === 1 ? "a part" : "parts"} of ${moveAsk.list.length === 1 ? "its" : "their"} own (with what is drawn with ${moveAsk.list.length === 1 ? "it" : "them"})? The animation stays the same.`}</span>
            <button type="button" disabled={moveAsk.busy} onClick={() => moveAsk.onAnswer(true)}>{moveAsk.busy ? "Checking…" : "Move up"}</button><button type="button" disabled={moveAsk.busy} onClick={() => moveAsk.onAnswer(false)}>No</button>
          </span>
        )}
        {moved && (
          <span className="cb-rig-pill cb-rig-removed" data-testid="rig-moved"><span>{moved.text}</span>
            <button type="button" title="Put it back inside the part it came from" onClick={moved.onPutBack}>Put back</button>
          </span>
        )}
        {asking && (
          <span className="cb-rig-pill cb-rig-ask" role="alertdialog" aria-label={asking.question ? "Rename the part?" : "Name the other side?"} data-testid="rig-ask"><span>{asking.question || `Is the ${asking.blue ? "blue" : "yellow"} part “${asking.name}”?`}</span>
            <button type="button" onClick={() => asking.onAnswer(true)}>Yes</button><button type="button" onClick={() => asking.onAnswer(false)}>No</button>
          </span>
        )}
        {autoNamed && (
          <span className="cb-rig-pill cb-rig-removed" data-testid="rig-auto-named"><span>{`Named ${autoNamed.named} ${autoNamed.named === 1 ? "part" : "parts"}${autoNamed.left ? ` · ${autoNamed.left} not recognised` : ""}`}</span>
            <button type="button" title="Put the names back as they were before Auto name" onClick={autoNamed.onUndo}>Undo</button>
          </span>
        )}
        {removed && (
          <span className="cb-rig-pill cb-rig-removed" data-testid="rig-removed"><span>{removed.count}<span className="cb-rig-long">{` unused ${removed.count === 1 ? "symbol" : "symbols"}`}</span> removed<span className="cb-rig-long"> from the Library</span></span>
            <button type="button" title="Put them back in this pose's Library" onClick={removed.onPutBack}>Put back</button>
          </span>
        )}
      </div>
      <button type="button" className="cb-rig-pill cb-rig-exit" data-testid="rig-exit" title="Leave Auto rig: the character goes back to its own place and size on the canvas" onClick={onExit}>
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" /></svg>Exit</button>
      <div className="cb-rig-foot" ref={foot}>
        {scan?.done && !listed && (
            <span className="cb-rig-pill cb-rig-removed" data-testid="rig-scanned"><span>{`Scan library named ${scan.done.names} ${scan.done.names === 1 ? "part" : "parts"} in ${scan.done.poses} ${scan.done.poses === 1 ? "pose" : "poses"}`}</span>
              <button type="button" title="Take these names out of the other poses again" onClick={scan.onUndo}>Undo</button>
            </span>
          )}
        <div className="cb-rig-row">
          <button type="button" className="cb-rig-pill cb-rig-auto" title="Names the other side of every part named Left or Right" onClick={onAuto}>Auto rig</button>
          <button type="button" className="cb-rig-pill cb-rig-auto" data-testid="rig-auto-name" title="Names every part it can recognise (head, torso, arms, legs, face…); the rest stay light grey for you to name" onClick={onAutoName}>Auto Name</button>
          {scan && <button type="button" className="cb-rig-pill cb-rig-auto" data-testid="rig-scan" disabled={scan.busy} title="Finds the same parts in this character's other poses and gives them the names of this pose. You see the list first." onClick={scan.onScan}>{scan.busy ? "Scanning…" : "Scan library"}</button>}
          {walk && (
            <span className="cb-rig-pill cb-rig-walk" role="group" aria-label="The character's poses">
              <button type="button" data-testid="rig-previous" disabled={walk.busy} title="Rig the character's previous pose (your scene is not changed)" onClick={() => walk.onStep(-1)}>‹ Previous</button>
              <span data-testid="rig-walk" aria-live="polite">{`Pose ${walk.index + 1} of ${walk.count} · ${walk.left ? `${walk.left} ${walk.left === 1 ? "part" : "parts"} left` : "all named"}`}</span>
              <button type="button" data-testid="rig-next" disabled={walk.busy} title="Rig the character's next pose (your scene is not changed)" onClick={() => walk.onStep(1)}>Next ›</button>
            </span>
          )}
        </div>
      </div>
      {scan && listed && (
        <div className="cb-rig-scan" style={{ bottom: footH, maxHeight: `calc(100% - ${footH + 54}px)` }} role="dialog" aria-label="Scan library" data-testid="rig-scan-list">
          <p>{giving ? `Names from ${scan.from} for the same parts of the other poses:` : `No more parts of the other poses are surely the same as those of ${scan.from}.`}</p>
          <ul>
            {listed.map((row) => (
              <li key={row.id} className={row.added ? "" : "none"}>
                <span>{row.name}</span><b>{row.parts ? `${row.named} of ${row.parts}` : "–"}</b><i>{row.added ? `+${row.added} ${row.added === 1 ? "name" : "names"}` : "nothing new"}</i>
                {row.note && <em>{row.note}</em>}
              </li>
            ))}
          </ul>
          <small>Names already there are not changed. The rest stay light grey: go through them with Next.</small>
          <div>
            <button type="button" onClick={scan.onCancel}>{giving ? "Cancel" : "Close"}</button>
            {giving > 0 && <button type="button" className="main" data-testid="rig-scan-apply" onClick={scan.onApply}>{`Apply ${giving} ${giving === 1 ? "name" : "names"}`}</button>}
          </div>
        </div>
      )}
    </div>
  );
}
