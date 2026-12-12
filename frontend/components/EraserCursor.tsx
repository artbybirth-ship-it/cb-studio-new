"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * The Eraser's pointer (the user's design, Eraser.svg): a thin circle as big as the eraser is on the screen, a cross and a dot in its
 * middle. It follows the pointer wherever the canvas hides its own (`cursor: none`), so Space (hand) and the panels keep theirs.
 * `size`: the eraser's width in screen pixels now (it grows and shrinks with the zoom).
 */
export default function EraserCursor({ size }: { size: () => number }) {
  const root = useRef<SVGSVGElement>(null);
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const last = useRef<{ x: number; y: number } | null>(null);
  const draw = useRef(() => undefined as void);
  draw.current = () => {
    const svg = root.current, at = last.current;
    if (!svg) return;
    const under = at && document.elementFromPoint(at.x, at.y);
    const shown = Boolean(under && getComputedStyle(under).cursor === "none");
    svg.style.display = shown ? "block" : "none";
    if (!shown || !at) return;
    const r = Math.max(0.5, sizeRef.current() / 2), box = r + 12;
    svg.setAttribute("width", String(box * 2)); svg.setAttribute("height", String(box * 2)); svg.setAttribute("viewBox", `${-box} ${-box} ${box * 2} ${box * 2}`);
    svg.style.transform = `translate(${at.x - box}px, ${at.y - box}px)`;
    svg.querySelectorAll("circle[data-ring]").forEach((ring) => ring.setAttribute("r", String(r)));
    // The cross keeps the design's size (its circle is 17.3 across) and shrinks with a smaller eraser; under 5 px only the dot is left.
    const k = Math.min(1, r / 8.66);
    svg.querySelector("[data-cross]")?.setAttribute("transform", `scale(${k})`);
    (svg.querySelector("[data-arms]") as SVGGElement).style.display = r < 2.5 ? "none" : "";
    svg.dataset.size = String(r * 2);
  };
  useEffect(() => {
    const move = (event: PointerEvent) => { last.current = { x: event.clientX, y: event.clientY }; draw.current(); };
    const gone = () => { last.current = null; draw.current(); };
    // Space, a zoom and [ ] change what is under the pointer, or its size, without moving it.
    const later = () => requestAnimationFrame(() => requestAnimationFrame(() => draw.current()));
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerdown", move, true);
    window.addEventListener("wheel", later, { capture: true, passive: true });
    window.addEventListener("keydown", later, true);
    window.addEventListener("keyup", later, true);
    document.documentElement.addEventListener("pointerleave", gone);
    return () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerdown", move, true);
      window.removeEventListener("wheel", later, true);
      window.removeEventListener("keydown", later, true);
      window.removeEventListener("keyup", later, true);
      document.documentElement.removeEventListener("pointerleave", gone);
    };
  }, []);
  useEffect(() => { draw.current(); });
  if (typeof document === "undefined") return null;
  const arms = "M0,-6.67V-2.29M0,2.29V6.67M-6.67,0H-2.29M2.29,0H6.67";
  return createPortal(
    <svg ref={root} className="cb-eraser-cursor" data-testid="eraser-cursor" aria-hidden="true" style={{ display: "none" }}>
      {/* a soft white edge under the black, so the pointer shows on dark drawings too */}
      <circle data-ring="" fill="none" stroke="#fff" strokeOpacity=".75" strokeWidth="2" />
      <circle data-ring="" fill="none" stroke="#000" strokeWidth=".5" />
      <g data-cross="">
        <g data-arms=""><path d={arms} stroke="#fff" strokeOpacity=".75" strokeWidth="1.8" /><path d={arms} stroke="#000" strokeWidth=".9" /></g>
        <circle r="1.2" fill="#fff" fillOpacity=".75" /><circle r=".6" fill="#000" />
      </g>
    </svg>, document.body);
}

type Pt = { x: number; y: number };
/** The drag going on, if any. Its keys are taken here, before the editor's own shortcuts (this listener is there first). */
let dragKey: ((event: KeyboardEvent) => void) | null = null;
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => dragKey?.(event), true);

/**
 * One drag of the eraser from its press: the points it passed (as `at` gives them; every one the mouse or pen reported) go to `live`
 * at most once a frame, and to `done` when it is let go. Escape, or losing the pointer, ends it with nothing done.
 */
export function eraserDrag(press: { clientX: number; clientY: number; pointerId: number }, at: (clientX: number, clientY: number) => Pt | null, live: (points: Pt[]) => void, done: (points: Pt[] | null) => void) {
  const points: Pt[] = [];
  const add = (x: number, y: number) => { const p = at(x, y); if (p) points.push(p); };
  add(press.clientX, press.clientY);
  let frame = 0;
  const show = () => { frame = 0; live(points); };
  const move = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    const all = event.getCoalescedEvents?.() || [];
    for (const one of all.length ? all : [event]) add(one.clientX, one.clientY);
    if (!frame) frame = requestAnimationFrame(show);
  };
  const end = (kept: boolean) => {
    if (frame) cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", up, true);
    window.removeEventListener("pointercancel", lost, true);
    dragKey = null;
    done(kept && points.length ? points : null);
  };
  const up = (event: PointerEvent) => { if (event.pointerId !== press.pointerId) return; add(event.clientX, event.clientY); end(true); };
  const lost = (event: PointerEvent) => { if (event.pointerId === press.pointerId) end(false); };
  const key = (event: KeyboardEvent) => {
    // Nothing else is done half-way through a drag (undo, another tool, the size); Escape drops it.
    if (event.key === " " || event.key === "Shift" || event.key === "Meta" || event.key === "Control" || event.key === "Alt") return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.key === "Escape") end(false);
  };
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", up, true);
  window.addEventListener("pointercancel", lost, true);
  dragKey = key;
  show();
}
