/**
 * Fingers on the canvas (phone app only, PhoneControls.tsx).
 *
 * Two fingers move and zoom the view, about the point between them; the scene itself does not change. One finger does what
 * the mouse does on the desktop. A corner handle keeps the shape (what Shift does on the desktop, which a phone has no key
 * for); the side handles stretch.
 *
 * The first finger of a pinch reaches the canvas before the second one lands. Where a press acts at once (Paint Bucket,
 * drawing, a pose's parts, a tap on the empty canvas, which deselects) it is held back for a moment, so a pinch does
 * nothing there. Other presses go straight through, because the canvas picks what is painted under a finger only from the
 * browser's own presses; if a second finger lands, what they began is put back where it was and ended.
 */
import { setPinching, stageView } from "./stageView";

const HOLD_MS = 120, SLOP = 6;
const MIN_ZOOM = 0.1, MAX_ZOOM = 200; // StageCanvas's own limits

const CORNERS = [
  ".cb-corner-scale-handle",
  ".cb-symbol-handle:is(.nw, .ne, .se, .sw)",
  ":is([data-testid='handle-nw'], [data-testid='handle-ne'], [data-testid='handle-se'], [data-testid='handle-sw'])",
].join(", ");
/** Typing and panels over the canvas keep their own touches. */
const NOT_CANVAS = "input, textarea, select, [contenteditable='true'], .cb-stage-text-editing, .cb-popover, [role='dialog'], [role='menu'], .cb-phone-scale";
/** Tools whose press acts at once. */
const ACTS_AT_ONCE = ".studio-stage-host:is(.color-pick-active, .cb-eraser-tool, .text-tool-active, .zoom-tool-active)";

type Finger = { id: number; x: number; y: number; x0: number; y0: number; target: EventTarget | null };
type Pinch = { distance: number; x: number; y: number; zoom: number; pan: { x: number; y: number }; origin: { x: number; y: number } };

const element = (target: EventTarget | null) => (target instanceof Element ? target : null);

export function attachCanvasTouch(): () => void {
  const fingers = new Map<number, Finger>();
  let held: { finger: Finger; timer: number } | null = null;
  let pinch: Pinch | null = null;
  let pinching = false; // until every finger is lifted
  let corner: number | null = null; // the finger dragging a corner handle
  let sending = false; // our own events pass through
  let frame = 0;

  const send = (type: string, finger: Finger, x: number, y: number, buttons: number) => {
    sending = true;
    const target = element(finger.target)?.isConnected ? finger.target! : window;
    target.dispatchEvent(new PointerEvent(type, { pointerId: finger.id, pointerType: "touch", isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true }));
    sending = false;
  };
  const release = () => {
    if (!held) return;
    const { finger, timer } = held;
    window.clearTimeout(timer);
    held = null;
    send("pointerdown", finger, finger.x0, finger.y0, 1);
  };
  const shouldHold = (target: Element, x: number, y: number) => {
    if (target.closest("button, [role='button']")) return false;
    if (target.closest(ACTS_AT_ONCE)) return true;
    if (target.closest(".studio-stage-host")) {
      // The pen, brush and shape tools draw on an overlay of their own; elsewhere only the empty canvas can wait.
      return Boolean(target.closest("svg")) || stageView()?.objectAt?.(x, y) === null;
    }
    return true; // a pose open in place, over the canvas
  };

  const pair = () => {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  const startPinch = () => {
    pinch = null;
    const api = stageView(), view = api?.getView?.();
    const a = api?.toWorld?.(0, 0), b = api?.toWorld?.(100, 0);
    if (!view || !a || !b || b.x <= a.x) return;
    const scale = 100 / (b.x - a.x); // screen px per stage px
    pinch = { ...pair(), zoom: view.zoom, pan: { x: view.x, y: view.y }, origin: { x: -a.x * scale, y: -a.y * scale } };
  };
  /** Worked out from where the pinch began, so nothing is lost when a frame is slow to draw. */
  const step = () => {
    frame = 0;
    if (!pinch || fingers.size !== 2) return;
    const now = pair();
    const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinch.zoom * now.distance / pinch.distance)), ratio = zoom / pinch.zoom;
    // The stage point that was between the fingers stays between them.
    stageView()?.setView?.({
      zoom,
      x: pinch.pan.x + (now.x - (pinch.x - pinch.origin.x) * ratio) - pinch.origin.x,
      y: pinch.pan.y + (now.y - (pinch.y - pinch.origin.y) * ratio) - pinch.origin.y,
    });
  };

  const onDown = (event: PointerEvent) => {
    if (sending || event.pointerType !== "touch") return;
    if (event.isPrimary) { fingers.clear(); if (held) window.clearTimeout(held.timer); held = null; pinch = null; pinching = false; setPinching(false); corner = null; }
    const target = element(event.target);
    if (!fingers.size && (!target?.closest(".cb-canvas-wrap") || target.closest(NOT_CANVAS))) return;
    if (!event.isPrimary && !fingers.size) return; // the first finger is somewhere else
    const finger: Finger = { id: event.pointerId, x: event.clientX, y: event.clientY, x0: event.clientX, y0: event.clientY, target: event.target };
    const first = [...fingers.values()][0];
    fingers.set(finger.id, finger);
    if (!first) {
      if (target!.closest(CORNERS)) corner = finger.id;
      if (shouldHold(target!, finger.x, finger.y)) {
        event.stopPropagation();
        held = { finger, timer: window.setTimeout(release, HOLD_MS) };
      }
      return;
    }
    event.stopPropagation();
    event.preventDefault();
    if (!pinching) {
      pinching = true;
      setPinching(true);
      corner = null;
      if (held) { window.clearTimeout(held.timer); held = null; }
      else {
        send("pointermove", first, first.x0, first.y0, 1);
        send("pointerup", first, first.x0, first.y0, 0);
      }
    }
    if (fingers.size === 2) startPinch(); else pinch = null;
  };
  const onMove = (event: PointerEvent) => {
    if (sending) return;
    const finger = fingers.get(event.pointerId);
    if (!finger) return;
    finger.x = event.clientX; finger.y = event.clientY;
    if (pinching) {
      event.stopPropagation();
      // Both fingers' moves arrive one after the other: read them together, once a frame.
      if (pinch && !frame) frame = requestAnimationFrame(step);
      return;
    }
    if (held) {
      if (Math.hypot(finger.x - finger.x0, finger.y - finger.y0) < SLOP) { event.stopPropagation(); return; }
      release();
    }
    if (corner === event.pointerId) Object.defineProperty(event, "shiftKey", { value: true });
  };
  const onUp = (event: PointerEvent) => {
    if (sending || !fingers.has(event.pointerId)) return;
    if (pinching) {
      event.stopPropagation();
      if (frame) { cancelAnimationFrame(frame); step(); }
      fingers.delete(event.pointerId);
      // One finger left: it does nothing more. Another one joining it pinches again.
      if (fingers.size === 2) startPinch(); else pinch = null;
      if (!fingers.size) { pinching = false; setPinching(false); }
      return;
    }
    if (held) {
      // A tap: the canvas gets the press now, and this release ends it.
      if (event.type === "pointerup") release(); else { window.clearTimeout(held.timer); held = null; }
    }
    if (corner === event.pointerId) { Object.defineProperty(event, "shiftKey", { value: true }); corner = null; }
    fingers.delete(event.pointerId);
  };

  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
  return () => {
    if (held) window.clearTimeout(held.timer);
    cancelAnimationFrame(frame);
    setPinching(false);
    window.removeEventListener("pointerdown", onDown, true);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onUp, true);
  };
}
