/**
 * The bar between the canvas and the timeline on the phone (the desktop's resize border, drawn finger-sized by phone.css).
 * Drag it: the timeline gets taller or shorter. Tap it, or drag it all the way down: the timeline closes to its play buttons;
 * tap again and it is back at its size. The size (one for upright, one for sideways) is remembered on the phone.
 */
import { setPinching } from "./stageView";

const KEY = "cb-phone-timeline";
const SLOP = 8; // px a finger may shake and still be a tap
const LEAST = 72; // below the play buttons: the ruler and one layer

type Saved = { up?: number; side?: number; closed?: boolean };

export function attachTimelineHandle(): () => void {
  const root = document.documentElement;
  let saved: Saved = {};
  try { saved = (JSON.parse(window.localStorage.getItem(KEY) || "{}") as Saved | null) || {}; } catch { /* storage closed, or not ours */ }
  const show = () => {
    for (const side of ["up", "side"] as const) {
      const height = saved[side];
      if (typeof height === "number" && height > 0) root.style.setProperty(`--pb-timeline-${side}`, `${height}px`);
      else root.style.removeProperty(`--pb-timeline-${side}`);
    }
    root.classList.toggle("cb-phone-timeline-closed", saved.closed === true);
  };
  const keep = () => { try { window.localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* not remembered */ } };
  show();

  let drag: { id: number; y0: number; y: number; from: number; least: number; most: number; side: "up" | "side"; before: Saved; moved: boolean } | null = null;
  let frame = 0;
  const step = () => {
    frame = 0;
    if (!drag) return;
    const height = drag.from + drag.y0 - drag.y;
    saved = height < drag.least - LEAST / 2
      ? { ...drag.before, closed: true } // opens again at the size it had
      : { ...drag.before, [drag.side]: Math.round(Math.max(drag.least, Math.min(drag.most, height))), closed: false };
    show();
  };
  const onDown = (event: PointerEvent) => {
    const handle = (event.target as HTMLElement | null)?.closest?.(".cb-panel-border-y");
    if (!handle) return;
    event.stopPropagation(); // the desktop's own resizing
    if (drag || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const timeline = document.querySelector(".cb-frame-timeline"), head = timeline?.querySelector(".cb-timeline-toolbar"), canvas = document.querySelector(".cb-canvas-wrap");
    if (!timeline || !head || !canvas) return;
    const from = timeline.getBoundingClientRect().height, least = head.getBoundingClientRect().height + LEAST;
    const spare = canvas.getBoundingClientRect().height - (parseFloat(getComputedStyle(canvas).minHeight) || 0);
    drag = {
      id: event.pointerId, y0: event.clientY, y: event.clientY, from, least, most: Math.max(least, from + spare),
      side: window.matchMedia("(orientation: landscape)").matches ? "side" : "up", before: saved, moved: false,
    };
  };
  const onMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return;
    event.stopPropagation();
    drag.y = event.clientY;
    if (!drag.moved) {
      if (Math.abs(drag.y - drag.y0) < SLOP) return;
      drag.moved = true;
      setPinching(true); // the canvas changes size with it: characters are shown as pictures until the finger lifts
    }
    if (!frame) frame = requestAnimationFrame(step);
  };
  const onUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.id) return;
    event.stopPropagation();
    cancelAnimationFrame(frame);
    if (event.type === "pointercancel") { saved = drag.before; show(); }
    else if (drag.moved) { drag.y = event.clientY; step(); keep(); }
    else { saved = { ...saved, closed: !saved.closed }; show(); keep(); }
    frame = 0;
    drag = null;
    setPinching(false);
  };
  // The desktop's double-click (default size) would come from two quick taps.
  const onDouble = (event: MouseEvent) => { if ((event.target as HTMLElement | null)?.closest?.(".cb-panel-border-y")) event.stopPropagation(); };

  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  window.addEventListener("dblclick", onDouble, true);
  return () => {
    cancelAnimationFrame(frame);
    if (drag) setPinching(false);
    root.classList.remove("cb-phone-timeline-closed");
    window.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onUp, true);
    window.removeEventListener("dblclick", onDouble, true);
  };
}
