"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * A small window over the editor that does not block it (Sound, Lip Sync). DialogDragManager moves it by its title bar and
 * remembers where it was left; it is not modal, so the canvas, the timeline and the shortcuts keep working.
 */
export default function FloatingWindow({ title, name, onClose, children }: { title: string; name: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <section className={`cb-float cb-float-${name}`} role="dialog" aria-label={title} data-drag-id={`cb-float-${name}`} data-keep-in-view>
      <header><strong>{title}</strong><button type="button" onClick={onClose} title="Close" aria-label={`Close ${title}`}>×</button></header>
      <div className="cb-sound-body">{children}</div>
    </section>,
    document.body,
  );
}
