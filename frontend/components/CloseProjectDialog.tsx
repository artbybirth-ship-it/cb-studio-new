"use client";

import { useEffect, useRef } from "react";
import PanelClose from "@/components/PanelClose";
import { useEscClose } from "@/lib/escClose";

export type CloseAnswer = "save" | "discard" | "cancel";

// While it is open the keys are its own (as in LargePictureDialog, added before the editor's listeners).
let open: { box: () => HTMLElement | null; answer: (answer: CloseAnswer) => void } | null = null;
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  if (!open) return;
  event.stopImmediatePropagation();
  if (event.key === "Escape") { event.preventDefault(); open.answer("cancel"); return; }
  // Return and Space press the button that has the focus; anywhere else Return is Save.
  const onButton = event.target instanceof HTMLButtonElement && open.box()?.contains(event.target);
  if (onButton && (event.key === "Enter" || event.key === " ")) return;
  if (event.key !== "Tab") event.preventDefault();
  if (event.key === "Enter") open.answer("save");
}, true);

/** Asked before a project with changes its .cb file doesn't have is closed. */
export default function CloseProjectDialog({ title, onAnswer }: { title: string; onAnswer: (answer: CloseAnswer) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const answerRef = useRef(onAnswer);
  answerRef.current = onAnswer;
  useEscClose(true, () => onAnswer("cancel"));
  useEffect(() => {
    const mine = { box: () => root.current, answer: (answer: CloseAnswer) => answerRef.current(answer) };
    open = mine;
    root.current?.querySelector<HTMLButtonElement>("button.cb-cp-ok")?.focus();
    return () => { if (open === mine) open = null; };
  }, []);
  return (
    <div className="cb-cp-modal">
      <div ref={root} tabIndex={-1} className="cb-light-dark cb-pencil-stroke cb-circle-size cb-large-picture" role="alertdialog" aria-modal="true" aria-label="Close project">
        <header><PanelClose onClose={() => onAnswer("cancel")} label="Cancel" />Close project</header>
        <div className="cb-large-picture-body">
          <p>Save changes to “{title}” before closing?</p>
          <p>If you don’t save, the project stays in CB Studio, but its .cb file is not updated.</p>
        </div>
        <div className="cb-cp-foot">
          <button type="button" className="cb-cp-reset" onClick={() => onAnswer("discard")}>Don’t Save</button>
          <button type="button" className="cb-cp-reset" onClick={() => onAnswer("cancel")}>Cancel</button>
          <button type="button" className="cb-cp-reset cb-cp-ok" onClick={() => onAnswer("save")}>Save</button>
        </div>
      </div>
    </div>
  );
}
