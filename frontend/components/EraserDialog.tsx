"use client";

import { useEffect, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";
import type { EraseMode } from "@/lib/eraser";

/**
 * Eraser options (the user's design, Eraser.svg): what the Eraser (E) takes: fills and lines (the default), only lines, or only fills.
 * Opened by a double-click on the tool, or E then Return. Return is OK, Escape cancels.
 */
export default function EraserDialog({ initial, onDone, onCancel }: { initial: EraseMode; onDone: (mode: EraseMode) => void; onCancel: () => void }) {
  const [mode, setMode] = useState<EraseMode>(initial);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  const rows: { key: EraseMode; label: string; title: string }[] = [
    { key: "both", label: "Erase fill and Stroke", title: "Everything drawn under the circle goes" },
    { key: "stroke", label: "Erase Stroke only", title: "Only lines go: fills stay as they are" },
    { key: "fill", label: "Erase Fill only", title: "Only fills go: lines stay as they are" },
  ];
  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-eraser-dialog" role="dialog" aria-modal="true" aria-label="Eraser"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") { event.preventDefault(); onCancel(); }
          else if (event.key === "Enter") { event.preventDefault(); onDone(mode); }
        }}>
        <header><PanelClose onClose={onCancel} label="Cancel" />Eraser</header>
        <div className="cb-eraser-body" role="radiogroup" aria-label="Erase">
          {rows.map((row) => (
            <button key={row.key} type="button" role="radio" aria-checked={mode === row.key} className="cb-eraser-row" title={row.title} onClick={() => setMode(row.key)}>
              <span className="cb-eraser-radio" aria-hidden="true" />
              <span>{row.label}</span>
            </button>
          ))}
        </div>
        <div className="cb-eraser-foot">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-eraser-ok" onClick={() => onDone(mode)}>OK</button>
        </div>
      </div>
    </div>
  );
}
