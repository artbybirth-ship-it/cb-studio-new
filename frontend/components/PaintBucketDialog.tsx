"use client";

import { useEffect, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";

/** Where the Paint Bucket's colour goes inside a symbol (a pose, a part): the symbol itself, so every use of it changes (Animate). */
export type BucketWithin = "symbol" | "selection";

/** What the Paint Bucket colours: "all" (a fill clicked takes the Fill colour, a line clicked the Stroke colour), only fills
 *  (lines are clicked through), or only lines (with the Stroke colour). */
export type BucketWorks = "all" | "fill" | "stroke";

/**
 * Paint Bucket options (the user's design, 2026-12-17): All / Work within Fill Only / Work within Stroke Only. Return is OK, Escape cancels.
 */
export default function PaintBucketDialog({ initial, onDone, onCancel }: { initial: BucketWorks; onDone: (works: BucketWorks) => void; onCancel: () => void }) {
  const [works, setWorks] = useState<BucketWorks>(initial);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.querySelector<HTMLButtonElement>("button.cb-bucket-ok")?.focus(); }, []);
  const rows: { key: BucketWorks; label: string; title: string }[] = [
    { key: "all", label: "All", title: "A fill clicked takes the Fill colour, a line clicked takes the Stroke colour" },
    { key: "fill", label: "Work within Fill Only", title: "Only fills change, with the Fill colour: lines are clicked through" },
    { key: "stroke", label: "Work within Stroke Only", title: "Only lines change, with the Stroke colour" },
  ];
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-bucket-dialog" role="dialog" aria-modal="true" aria-label="Paint Bucket"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter") { event.preventDefault(); onDone(works); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />Paint Bucket</header>
        <div className="cb-bucket-body" role="radiogroup" aria-label="Paint Bucket works on">
          {rows.map((row) => (
            <button key={row.key} type="button" role="radio" aria-checked={works === row.key} className="cb-bucket-row" title={row.title} onClick={() => setWorks(row.key)}>
              <span className="cb-bucket-radio" aria-hidden="true" />
              <span>{row.label}</span>
            </button>
          ))}
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok cb-bucket-ok" onClick={() => onDone(works)}>OK</button>
        </div>
      </div>
    </div>
  );
}
