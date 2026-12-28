"use client";

import { useEffect } from "react";

/**
 * Makes every floating box movable, app-wide, with no code in the box itself:
 *  - a dialog (`role="dialog"`) drags by its direct `<header>`;
 *  - anything else drags by an element marked `data-drag-handle`;
 *  - a box marked `data-own-drag` moves itself (the Library) and is left alone, or it would move twice as far as the mouse.
 * The box that moves is the handle's parent (or the nearest `data-drag-box`). The offset is the CSS
 * `translate` property, so a box's own `transform` (e.g. centring) keeps working. Positions are
 * remembered per box for the session; double-clicking the handle puts the box back. Part of the
 * handle always stays on screen.
 *
 * No dialog opens in the middle of the canvas (2026-12-17): one that would opens beside the selection (right of it, else left), or at the
 * canvas's right edge when nothing is selected, every time it opens. Big windows (the Character Pose editor, Export) and boxes that do not
 * open centred keep their own place. Double-clicking the handle puts it beside the selection again.
 *
 * A box marked `data-keep-in-view` (one that grows after it opens) is brought wholly back into the window when it or the window changes size.
 */

const HANDLE = '[role="dialog"]:not([data-own-drag]) > header, [data-drag-handle]';
// Pressing these inside a handle uses them instead of dragging.
const INTERACTIVE = 'button, input, select, textarea, a, label, [role="option"], [role="menuitem"], [contenteditable="true"]';
const STORAGE_KEY = "cb-dialog-positions";
const KEEP_VISIBLE = 60; // px of the handle kept inside the window horizontally

type Offset = { x: number; y: number };

const readPositions = (): Record<string, Offset> => {
  try { return JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) || "{}") || {}; } catch { return {}; }
};
const writePosition = (key: string, offset: Offset | null) => {
  try {
    const positions = readPositions();
    if (offset) positions[key] = offset; else delete positions[key];
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
  } catch { /* storage blocked: positions just aren't remembered */ }
};

const boxOf = (handle: Element) => (handle.closest("[data-drag-box]") as HTMLElement | null) || (handle.parentElement as HTMLElement | null);

const keyOf = (box: HTMLElement) => {
  const owner = box.closest<HTMLElement>("[data-drag-id], [aria-label], [aria-labelledby]");
  if (!owner) return box.className.split(" ")[0] || "box";
  if (owner.dataset.dragId) return owner.dataset.dragId;
  const labelledBy = owner.getAttribute("aria-labelledby");
  return owner.getAttribute("aria-label") || (labelledBy && document.getElementById(labelledBy)?.textContent?.trim()) || box.className.split(" ")[0] || "box";
};

const currentOffset = (box: HTMLElement): Offset => ({ x: Number(box.dataset.dragX || 0), y: Number(box.dataset.dragY || 0) });

/** Clamps a wanted offset so the handle stays reachable, measured from where it is now. */
const clampOffset = (box: HTMLElement, handle: Element, wanted: Offset): Offset => {
  const now = currentOffset(box);
  const rect = handle.getBoundingClientRect();
  // The handle's rectangle without any offset.
  const left = rect.left - now.x, right = rect.right - now.x, top = rect.top - now.y;
  const keep = Math.min(KEEP_VISIBLE, rect.width);
  const minX = keep - right, maxX = window.innerWidth - keep - left;
  const minY = -top, maxY = window.innerHeight - Math.min(rect.height, 40) - top;
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, wanted.x))),
    y: Math.round(Math.max(minY, Math.min(maxY, wanted.y))),
  };
};

const applyOffset = (box: HTMLElement, offset: Offset) => {
  box.dataset.dragX = String(offset.x);
  box.dataset.dragY = String(offset.y);
  box.style.translate = offset.x || offset.y ? `${offset.x}px ${offset.y}px` : "";
};

/** Moves a moved box so that all of it is in the window (its top first, when it is taller than the window). */
const pullIn = (box: HTMLElement) => {
  const now = currentOffset(box);
  if (!now.x && !now.y) return;
  const rect = box.getBoundingClientRect();
  const dx = Math.max(-rect.left, Math.min(0, window.innerWidth - rect.right));
  const dy = Math.max(-rect.top, Math.min(0, window.innerHeight - rect.bottom));
  if (dx || dy) applyOffset(box, { x: Math.round(now.x + dx), y: Math.round(now.y + dy) });
};

const GAP = 16, MARGIN = 8;
const shown = (r: DOMRect) => r.width >= 1 && r.height >= 1;
const union = (rects: DOMRect[]) => {
  const list = rects.filter(shown);
  if (!list.length) return null;
  const left = Math.min(...list.map((r) => r.left)), top = Math.min(...list.map((r) => r.top));
  return { left, top, right: Math.max(...list.map((r) => r.right)), bottom: Math.max(...list.map((r) => r.bottom)) };
};
/** The canvas on screen (the scene's stage host), or null when there is none (the dashboard, a page with no editor). */
const stageRect = () => {
  const host = document.querySelector<HTMLElement>(".studio-stage-host");
  const r = host?.getBoundingClientRect();
  return r && shown(r) ? r : null;
};
/** The selection's box on screen: a symbol's or a group's box, the transform box, the blue outlines, else the selected items themselves. */
const selectionRect = () => {
  const host = document.querySelector<HTMLElement>(".studio-stage-host");
  if (!host) return null;
  const sets = [".cb-symbol-box polygon", ".cb-group-box", ".cb-transform-box, .cb-selection-outline",
    ".cb-character-tight-hitbox.selected, .cb-stage-prop.selected, .cb-stage-text.selected"];
  for (const set of sets) {
    const box = union(Array.from(host.querySelectorAll(set)).map((node) => node.getBoundingClientRect()));
    if (box) return box;
  }
  return null;
};
/** Moves a dialog that opens centred over the canvas to the side of the selection (or of the canvas). False: it keeps its place. */
const placeBeside = (box: HTMLElement) => {
  const stage = stageRect();
  if (!stage || box.closest("[data-keep-place]")) return false;
  const now = currentOffset(box), rect = box.getBoundingClientRect();
  if (!shown(rect)) return false;
  const w = rect.width, h = rect.height;
  if (w > window.innerWidth * 0.45 || h > window.innerHeight * 0.85) return false;
  // Only a box that opens centred (on the window or on the canvas) is moved: panels opening beside a tool stay where they are.
  const cx = rect.left - now.x + w / 2, cy = rect.top - now.y + h / 2;
  const centred = (Math.abs(cx - window.innerWidth / 2) < 80 || Math.abs(cx - (stage.left + stage.right) / 2) < 80) && cy > stage.top && cy < stage.bottom;
  if (!centred) return false;
  const sel = selectionRect();
  const onStage = sel && sel.right > stage.left && sel.left < stage.right && sel.bottom > stage.top && sel.top < stage.bottom ? sel : null;
  let x: number, y: number;
  if (onStage) {
    const right = onStage.right + GAP, left = onStage.left - GAP - w;
    // Beside it on the canvas, else beside it anywhere in the window, else (it fills the canvas) at the canvas's right edge.
    if (right + w <= stage.right - MARGIN) x = right;
    else if (left >= stage.left + MARGIN) x = left;
    else if (right + w <= window.innerWidth - MARGIN) x = right;
    else if (left >= MARGIN) x = left;
    else x = stage.right - w - GAP;
    y = Math.max(onStage.top, stage.top + MARGIN);
  } else {
    x = stage.right - w - GAP;
    y = stage.top + GAP;
  }
  x = Math.max(MARGIN, Math.min(window.innerWidth - w - MARGIN, x));
  y = Math.max(MARGIN, Math.min(window.innerHeight - h - MARGIN, y));
  applyOffset(box, { x: Math.round(now.x + x - rect.left), y: Math.round(now.y + y - rect.top) });
  box.dataset.placedBeside = "1";
  return true;
};

export default function DialogDragManager() {
  useEffect(() => {
    let drag: { box: HTMLElement; handle: Element; key: string; startX: number; startY: number; from: Offset; pointerId: number } | null = null;

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const handle = event.target.closest(HANDLE);
      if (!handle || event.target.closest(INTERACTIVE)) return;
      const box = boxOf(handle);
      if (!box) return;
      event.preventDefault(); // no text selection while dragging
      drag = { box, handle, key: keyOf(box), startX: event.clientX, startY: event.clientY, from: currentOffset(box), pointerId: event.pointerId };
      box.classList.add("cb-dragging");
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      applyOffset(drag.box, clampOffset(drag.box, drag.handle, { x: drag.from.x + event.clientX - drag.startX, y: drag.from.y + event.clientY - drag.startY }));
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      drag.box.classList.remove("cb-dragging");
      const offset = currentOffset(drag.box);
      if (offset.x !== drag.from.x || offset.y !== drag.from.y) writePosition(drag.key, offset);
      drag = null;
    };
    const onDoubleClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest(INTERACTIVE)) return;
      const handle = event.target.closest(HANDLE);
      const box = handle && boxOf(handle);
      if (!box) return;
      writePosition(keyOf(box), null);
      if (box.dataset.placedBeside) { applyOffset(box, { x: 0, y: 0 }); placeBeside(box); return; }
      applyOffset(box, { x: 0, y: 0 });
    };

    const grown = new ResizeObserver((entries) => entries.forEach((entry) => pullIn(entry.target as HTMLElement)));
    // A box that opens centred goes beside the selection; any other goes back where the user last left it.
    const restore = (handle: Element) => {
      const box = boxOf(handle);
      if (!box || box.dataset.dragRestored) return;
      box.dataset.dragRestored = "1";
      if (box.hasAttribute("data-keep-in-view")) grown.observe(box);
      if (placeBeside(box)) return;
      const saved = readPositions()[keyOf(box)];
      if (saved) applyOffset(box, clampOffset(box, handle, saved));
    };
    const scan = (root: ParentNode) => root.querySelectorAll(HANDLE).forEach(restore);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        record.addedNodes.forEach((node) => {
          if (!(node instanceof Element)) return;
          if (node.matches(HANDLE)) restore(node);
          scan(node);
        });
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    scan(document);

    // After the window shrinks, pull moved boxes back so their handle is still reachable.
    const onResize = () => {
      document.querySelectorAll<HTMLElement>("[data-drag-x]").forEach((box) => {
        const handle = box.querySelector(HANDLE) || (box.matches(HANDLE) ? box : null);
        if (handle) applyOffset(box, clampOffset(box, handle, currentOffset(box)));
        if (box.hasAttribute("data-keep-in-view")) pullIn(box);
      });
    };

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    document.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("resize", onResize);
    return () => {
      observer.disconnect();
      grown.disconnect();
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      document.removeEventListener("dblclick", onDoubleClick);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return null;
}
