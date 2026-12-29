"use client";
/**
 * Scale for the part picked in an open pose (phone app only): − / + and a number above the play buttons, so a swapped
 * part can be resized without catching its small handles. Sliding a finger on the number changes it, as on Opacity. Width and height change together.
 */
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import Popover from "@/components/Popover";
import { changePosePart, usePoseNumbers } from "@/lib/poseNumbers";
import { scrubProps } from "@/lib/scrub";

// The number is the part's size in % of its own drawing (often far from 100), so − / + and the list change the size it has now.
const STEP = 1.05, LEAST = 0.1;
const TIMES = [{ label: "½×", by: 0.5 }, { label: "¾×", by: 0.75 }, { label: "1¼×", by: 1.25 }, { label: "1½×", by: 1.5 }, { label: "2×", by: 2 }];

export default function PhoneScale() {
  const part = usePoseNumbers();
  const [text, setText] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const chevron = useRef<HTMLButtonElement>(null);
  const canvas = typeof document === "undefined" ? null : document.querySelector(".cb-canvas-wrap");
  const numbers = part && part.count === 1 && !part.locked && !part.paths ? part.numbers : null;
  if (!canvas || !numbers || !numbers.w) return null;

  const exact = Math.abs(numbers.w), size = Math.round(exact);
  const scale = (next: number) => {
    const w = Math.max(LEAST, next) * Math.sign(numbers.w);
    changePosePart({ w, h: (numbers.h * w) / numbers.w });
  };
  const commit = () => {
    const typed = parseFloat((text ?? "").replace(",", "."));
    setText(null);
    if (Number.isFinite(typed) && typed !== size) scale(typed);
  };
  return createPortal(
    <div className="cb-phone-scale" onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}>
      <span>Scale</span>
      <button type="button" aria-label="Smaller" onClick={() => scale(exact / STEP)}>−</button>
      <input type="text" inputMode="decimal" aria-label="Scale in percent" value={text ?? `${size}%`}
        // Each pixel slid is 1% of the size the part has when the finger comes down; the whole slide is one Undo step.
        {...scrubProps({ value: exact, onChange: (next) => { setText(null); scale(next); }, min: LEAST, step: exact / 100, decimals: 2 })}
        onFocus={(event) => { const input = event.currentTarget; setText(String(size)); requestAnimationFrame(() => input.select()); }}
        onChange={(event) => setText(event.target.value)} onBlur={commit}
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Enter") event.currentTarget.blur(); }} />
      <button ref={chevron} type="button" aria-label="Times bigger or smaller" aria-expanded={list} onClick={() => setList((open) => !open)}>⌄</button>
      <button type="button" aria-label="Bigger" onClick={() => scale(exact * STEP)}>+</button>
      <Popover open={list} anchorRef={chevron} onClose={() => setList(false)} align="end" className="cb-ctl-menu" aria-label="Times bigger or smaller">
        <div data-text-ui>{TIMES.map(({ label, by }) => <button key={label} type="button" role="menuitem" onClick={() => { scale(exact * by); setList(false); }}>{label}</button>)}</div>
      </Popover>
    </div>,
    canvas,
  );
}
