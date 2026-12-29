"use client";
/**
 * The phone app's layout for the editor (mobile build only: app/m/editor/page.mobile.tsx).
 *
 * The editor itself is the desktop one; phone.css rearranges it for a phone (tools in a bar at the bottom, Libraries and
 * tool menus as sheets from the bottom), and this adds what a phone lacks: buttons for what the desktop does with the
 * keyboard (undo, redo, delete, copy, paste…), a button that opens Libraries, and closing that sheet once something from it
 * is on the canvas. The buttons press the editor's own shortcuts, so they do exactly what the keys do on the desktop.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { attachCanvasTouch } from "./canvasTouch";
import { attachTimelineHandle } from "./timelineHandle";
import PhoneScale from "./PhoneScale";
import "./phone.css";

type Shortcut = { code: string; key: string; ctrl?: boolean; shift?: boolean };

/** Presses a shortcut as the keyboard would (Ctrl, as on Windows: the editor takes Ctrl or ⌘). */
function press({ code, key, ctrl, shift }: Shortcut) {
  const init = { code, key, ctrlKey: Boolean(ctrl), shiftKey: Boolean(shift), bubbles: true, cancelable: true };
  document.body.dispatchEvent(new KeyboardEvent("keydown", init));
  document.body.dispatchEvent(new KeyboardEvent("keyup", init));
}

const UNDO: Shortcut = { code: "KeyZ", key: "z", ctrl: true };
const REDO: Shortcut = { code: "KeyZ", key: "z", ctrl: true, shift: true };
const DELETE: Shortcut = { code: "Delete", key: "Delete" };

const MORE: Array<{ label: string; shortcut: Shortcut }> = [
  { label: "Copy", shortcut: { code: "KeyC", key: "c", ctrl: true } },
  { label: "Cut", shortcut: { code: "KeyX", key: "x", ctrl: true } },
  { label: "Paste", shortcut: { code: "KeyV", key: "v", ctrl: true } },
  { label: "Paste in place", shortcut: { code: "KeyV", key: "v", ctrl: true, shift: true } },
  { label: "Select all", shortcut: { code: "KeyA", key: "a", ctrl: true } },
  { label: "Bring forward", shortcut: { code: "BracketRight", key: "]", ctrl: true } },
  { label: "Send backward", shortcut: { code: "BracketLeft", key: "[", ctrl: true } },
  { label: "Group", shortcut: { code: "KeyG", key: "g", ctrl: true } },
  { label: "Ungroup", shortcut: { code: "KeyG", key: "g", ctrl: true, shift: true } },
];

const icon = (path: ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{path}</svg>
);
const UndoIcon = () => icon(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>);
const RedoIcon = () => icon(<><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>);
const TrashIcon = () => icon(<><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13" /><path d="M9 7V4h6v3" /></>);
const MoreIcon = () => icon(<><circle cx="12" cy="5" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="12" cy="19" r="1.2" /></>);
const LibraryIcon = () => icon(<><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>);
const CharacterIcon = () => icon(<><circle cx="12" cy="7" r="3.5" /><path d="M5 21v-2.5A5.5 5.5 0 0 1 10.5 13h3a5.5 5.5 0 0 1 5.5 5.5V21" /></>);

/** Which side panel the editor shows: Libraries, or the selected character's panel. */
function useSidePanel(): "library" | "character" {
  const [kind, setKind] = useState<"library" | "character">("library");
  useEffect(() => {
    const look = () => setKind(document.querySelector(".cb-character-editor-panel") ? "character" : "library");
    look();
    // At most once a frame: the editor changes the page often (playback).
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; look(); });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return kind;
}

export default function PhoneControls() {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const sidePanel = useSidePanel();

  // The phone layout (phone.css) applies while this is on the page.
  useEffect(() => {
    document.documentElement.classList.add("cb-phone");
    return () => document.documentElement.classList.remove("cb-phone", "cb-phone-library-open");
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("cb-phone-library-open", libraryOpen);
  }, [libraryOpen]);

  // Something picked in Libraries is now on the canvas: show the canvas. Opening a character (its poses) or a folder
  // stays in Libraries.
  useEffect(() => {
    if (!libraryOpen) return;
    const onClick = (event: MouseEvent) => {
      const card = (event.target as HTMLElement | null)?.closest?.(".cb-library-panel .cb-visual-card");
      if (card && !card.classList.contains("cb-character-card")) window.setTimeout(() => setLibraryOpen(false), 120);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [libraryOpen]);

  // A tool menu opening (the bottom bar) closes Libraries, and the other way round, so one sheet shows at a time.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.(".cb-tool-rail")) setLibraryOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, []);

  // The Colour Picker and the Swap panel put the cursor in a box (colour code, search) when they open, which on a phone
  // brings up the keyboard over them. There the box takes the cursor only when tapped.
  useEffect(() => {
    let tapped: EventTarget | null = null;
    const onPointerDown = (event: PointerEvent) => { tapped = event.target; };
    const onFocusIn = (event: FocusEvent) => {
      const field = event.target as HTMLElement | null;
      if (field instanceof HTMLInputElement && field.closest(".cb-cp-dialog, .cb-swap-panel") && !(tapped instanceof Node && field.contains(tapped))) field.blur();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => { document.removeEventListener("pointerdown", onPointerDown, true); document.removeEventListener("focusin", onFocusIn, true); };
  }, []);

  // Canvas: two fingers zoom and move the view; corner handles keep the shape.
  useEffect(() => attachCanvasTouch(), []);

  // The bar above the timeline: drag for its height, tap to close or open it.
  useEffect(() => attachTimelineHandle(), []);

  // Timeline: a quick swipe on the frames scrolls it (and glides on), as lists do on a phone. A finger held still for a
  // moment first works as the mouse does on the desktop (select frames, drag keyframes and clips); a tap selects a frame;
  // the ruler moves the playhead. Two fingers scroll it too, and pinching zooms it (the head's hidden − / + buttons).
  useEffect(() => {
    type Touch = { id: number; x: number; y: number; target: EventTarget | null };
    const down = new Map<number, Touch>();
    let gesture: { tracks: HTMLElement; x: number; y: number; d: number } | null = null;
    let ending = false; // the made-up pointerup that ends the first finger's press
    let replaying = false; // the made-up pointerdown that hands a held finger to the timeline
    const inTracks = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.<HTMLElement>(".cb-timeline-tracks") ?? null;
    const pair = () => {
      const [a, b] = [...down.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 };
    };

    // One finger on the frames. "wait": the timeline has not seen the press yet; "scroll": a swipe; "edit": the timeline has it.
    const HOLD_MS = 250, SLOP = 10;
    type Swipe = {
      tracks: HTMLElement; id: number; target: EventTarget | null; x0: number; y0: number; x: number; y: number; t: number;
      mode: "wait" | "scroll" | "edit"; axis: "x" | "y" | "both"; vx: number; vy: number; timer: number;
    };
    let swipe: Swipe | null = null;
    let glide = 0;
    const stopGlide = () => { cancelAnimationFrame(glide); glide = 0; };
    const handOver = (s: Swipe) => {
      window.clearTimeout(s.timer);
      s.mode = "edit";
      replaying = true;
      s.target?.dispatchEvent(new PointerEvent("pointerdown", { pointerId: s.id, pointerType: "touch", isPrimary: true, button: 0, buttons: 1, clientX: s.x0, clientY: s.y0, bubbles: true, cancelable: true }));
      replaying = false;
    };
    const startGlide = (tracks: HTMLElement, vx: number, vy: number) => {
      let last = performance.now();
      const run = (now: number) => {
        const dt = Math.min(48, now - last); last = now;
        tracks.scrollLeft -= vx * dt; tracks.scrollTop -= vy * dt;
        const decay = Math.pow(0.95, dt / 16);
        vx *= decay; vy *= decay;
        glide = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(run) : 0;
      };
      if (Math.hypot(vx, vy) > 0.1) glide = requestAnimationFrame(run);
    };

    const onDown = (event: PointerEvent) => {
      if (replaying || event.pointerType !== "touch") return;
      if (event.isPrimary) { down.clear(); gesture = null; } // a new touch: nothing is still down
      const tracks = inTracks(event.target);
      if (tracks) stopGlide();
      const first = [...down.values()].find((touch) => inTracks(touch.target));
      down.set(event.pointerId, { id: event.pointerId, x: event.clientX, y: event.clientY, target: event.target });
      const target = event.target as HTMLElement | null;
      if (event.isPrimary && tracks && target?.closest?.(".cb-track-lane") && !target.closest(".cb-ease-box, .cb-ease-input, input, button")) {
        // Held back until it is known whether this is a swipe.
        event.stopPropagation();
        const s: Swipe = { tracks, id: event.pointerId, target: event.target, x0: event.clientX, y0: event.clientY, x: event.clientX, y: event.clientY, t: event.timeStamp, mode: "wait", axis: "both", vx: 0, vy: 0, timer: 0 };
        swipe = s;
        s.timer = window.setTimeout(() => { if (swipe === s && s.mode === "wait") handOver(s); }, HOLD_MS);
        return;
      }
      if (!tracks || !first || down.size !== 2) return;
      // The second finger: the timeline does not see it, and the first finger's press (if the timeline has it) ends where it began.
      event.stopPropagation();
      event.preventDefault();
      gesture = { tracks, ...pair() };
      const held = swipe && swipe.id === first.id && swipe.mode !== "edit";
      if (swipe) { window.clearTimeout(swipe.timer); swipe = null; }
      if (held) return;
      ending = true;
      first.target?.dispatchEvent(new PointerEvent("pointerup", { pointerId: first.id, pointerType: "touch", isPrimary: true, clientX: first.x, clientY: first.y, bubbles: true }));
      ending = false;
    };
    const onMove = (event: PointerEvent) => {
      const touch = down.get(event.pointerId);
      if (!touch) return;
      touch.x = event.clientX; touch.y = event.clientY;
      if (swipe && swipe.id === event.pointerId && swipe.mode !== "edit") {
        event.stopPropagation();
        const s = swipe;
        if (s.mode === "wait") {
          const dx = event.clientX - s.x0, dy = event.clientY - s.y0;
          if (Math.hypot(dx, dy) < SLOP) return;
          window.clearTimeout(s.timer);
          s.mode = "scroll";
          s.axis = Math.abs(dx) > 2 * Math.abs(dy) ? "x" : Math.abs(dy) > 2 * Math.abs(dx) ? "y" : "both";
        }
        const dx = s.axis === "y" ? 0 : event.clientX - s.x, dy = s.axis === "x" ? 0 : event.clientY - s.y;
        s.tracks.scrollLeft -= dx; s.tracks.scrollTop -= dy;
        const dt = Math.max(1, event.timeStamp - s.t);
        s.vx = 0.7 * (dx / dt) + 0.3 * s.vx; s.vy = 0.7 * (dy / dt) + 0.3 * s.vy;
        s.x = event.clientX; s.y = event.clientY; s.t = event.timeStamp;
        return;
      }
      if (!gesture || down.size !== 2) return;
      event.stopPropagation();
      // Both fingers' moves arrive one after the other: read them together, once a frame.
      if (!frame) frame = requestAnimationFrame(step);
    };
    let frame = 0;
    const step = () => {
      frame = 0;
      if (!gesture || down.size !== 2) return;
      const now = pair();
      gesture.tracks.scrollLeft -= now.x - gesture.x;
      gesture.tracks.scrollTop -= now.y - gesture.y;
      gesture.x = now.x; gesture.y = now.y;
      const ratio = now.d / gesture.d;
      if (ratio > 1.15 || ratio < 1 / 1.15) {
        document.querySelector<HTMLButtonElement>(ratio > 1 ? ".cb-head-plus" : ".cb-head-minus")?.click();
        gesture.d = now.d;
      }
    };
    const onUp = (event: PointerEvent) => {
      if (ending || !down.delete(event.pointerId)) return;
      if (swipe && swipe.id === event.pointerId) {
        const s = swipe;
        swipe = null;
        window.clearTimeout(s.timer);
        // A tap: the timeline gets the press now, and this release ends it (a click, as before).
        if (s.mode === "wait") { if (event.type === "pointerup") handOver(s); else event.stopPropagation(); }
        else if (s.mode === "scroll") {
          event.stopPropagation();
          // A finger that stopped before lifting does not glide.
          if (event.timeStamp - s.t < 80) startGlide(s.tracks, s.vx, s.vy);
        }
        return;
      }
      if (gesture) { event.stopPropagation(); if (!down.size) gesture = null; }
    };
    const options = { capture: true } as const;
    window.addEventListener("pointerdown", onDown, options);
    window.addEventListener("pointermove", onMove, options);
    window.addEventListener("pointerup", onUp, options);
    window.addEventListener("pointercancel", onUp, options);
    return () => {
      cancelAnimationFrame(frame);
      stopGlide();
      if (swipe) window.clearTimeout(swipe.timer);
      window.removeEventListener("pointerdown", onDown, options);
      window.removeEventListener("pointermove", onMove, options);
      window.removeEventListener("pointerup", onUp, options);
      window.removeEventListener("pointercancel", onUp, options);
    };
  }, []);

  const run = useCallback((shortcut: Shortcut) => {
    setMoreOpen(false);
    press(shortcut);
  }, []);

  return (
    <>
      <div className="cb-phone-actions" role="toolbar" aria-label="Edit">
        <button type="button" aria-label="Undo" onClick={() => run(UNDO)}><UndoIcon /></button>
        <button type="button" aria-label="Redo" onClick={() => run(REDO)}><RedoIcon /></button>
        <button type="button" aria-label="Delete" onClick={() => run(DELETE)}><TrashIcon /></button>
        <button type="button" aria-label="More" aria-expanded={moreOpen} className={moreOpen ? "open" : ""} onClick={() => setMoreOpen((open) => !open)}><MoreIcon /></button>
      </div>
      {moreOpen && (
        <>
          <div className="cb-phone-scrim" onClick={() => setMoreOpen(false)} />
          <div className="cb-phone-more" role="menu" aria-label="More">
            {MORE.map((item) => (
              <button key={item.label} type="button" role="menuitem" onClick={() => run(item.shortcut)}>{item.label}</button>
            ))}
          </div>
        </>
      )}
      <button type="button" className={`cb-phone-library-button ${libraryOpen ? "open" : ""}`} aria-label={sidePanel === "character" ? "Character" : "Libraries"}
        aria-expanded={libraryOpen} onClick={() => setLibraryOpen((open) => !open)}>
        {sidePanel === "character" ? <><CharacterIcon /><span>Character</span></> : <><LibraryIcon /><span>Library</span></>}
      </button>
      {libraryOpen && <div className="cb-phone-scrim cb-phone-library-scrim" onClick={() => setLibraryOpen(false)} />}
      <PhoneScale />
    </>
  );
}
