"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { addOwnWords, isKnown, loadSpelling, startsAWord, suggest, wordsOf } from "@/lib/spell";
import { addWord, loadMemory, onMemory } from "@/lib/memory";

/**
 * British English spelling in every text box of CB Studio, with no code in the boxes themselves (mounted once, in app/layout):
 *  - while a box has the cursor, a misspelled word (lib/spell) gets a red wavy line (a see-through copy of the box's text over it; the
 *    Text tool's text on the canvas uses a CSS highlight);
 *  - when a misspelled word is finished (or the cursor is put in it, or it is right-clicked) a list of up to 4 corrections opens under the
 *    box (above it when the box is near the bottom row): a click, or ↓ / ↑ and Enter, puts one in; Esc closes it; typing on ignores it.
 *    "Add “…” to dictionary" keeps the word for everyone (lib/memory);
 *  - a box may offer whole names too (provideSuggestions: Auto rig's names of parts with a like shape): they show under the corrections.
 * Left alone: boxes for numbers, codes and colours (seven characters or fewer), search boxes, and anything inside [data-nospell].
 */

type Field = HTMLInputElement | HTMLTextAreaElement;
type Box = Field | HTMLElement;
type Item = { kind: "fix" | "name" | "add"; value: string };
type List = { box: Box; start: number; end: number; word: string; fixes: string[]; names: string[]; anchor: DOMRect };
type Marks = { box: Field; text: string; bad: Array<{ start: number; end: number }> };

const providers = new WeakMap<Element, (text: string) => string[]>();
/** Whole names a box offers as it is typed in (null: none). Call refreshSuggestions() when they change. */
export function provideSuggestions(box: Element | null, offer: ((text: string) => string[]) | null) {
  if (!box) return;
  if (offer) providers.set(box, offer); else providers.delete(box);
}
export const refreshSuggestions = () => window.dispatchEvent(new Event("cb-suggestions"));

const isField = (el: Element): el is Field => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
function checkable(target: EventTarget | null): Box | null {
  if (!(target instanceof HTMLElement) || target.closest("[data-nospell]")) return null;
  if (target instanceof HTMLInputElement) {
    if (!(target.type === "text" || target.type === "") || target.readOnly || target.disabled) return null;
    if (target.maxLength > 0 && target.maxLength <= 7) return null;
    if (target.inputMode === "numeric" || target.inputMode === "decimal") return null;
    if (/search|code|colou?r|hex|url|e-?mail|password/i.test(`${target.placeholder} ${target.getAttribute("aria-label") || ""} ${target.name}`)) return null;
    return target;
  }
  if (target instanceof HTMLTextAreaElement) return target.readOnly || target.disabled ? null : target;
  return target.isContentEditable && target.contentEditable !== "inherit" ? target : null;
}
const textOf = (box: Box) => (isField(box) ? box.value : box.textContent || "");
function caretOf(box: Box): number {
  if (isField(box)) return box.selectionStart ?? box.value.length;
  const sel = window.getSelection();
  if (!sel?.focusNode || !box.contains(sel.focusNode)) return textOf(box).length;
  const range = document.createRange();
  range.selectNodeContents(box);
  range.setEnd(sel.focusNode, sel.focusOffset);
  return range.toString().length;
}
/** The text from `start` to `end` of an editable element, as a range. */
function rangeIn(box: HTMLElement, start: number, end: number): Range {
  const range = document.createRange(), walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let seen = 0, began = false;
  range.selectNodeContents(box);
  range.collapse(false);
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    const length = node.data.length;
    if (!began && start <= seen + length) { range.setStart(node, start - seen); began = true; }
    if (began && end <= seen + length) { range.setEnd(node, end - seen); break; }
    seen += length;
  }
  return range;
}
/** Puts `value` in place of `start`…`end`; the cursor stays where it was in the text (after the word: still after it). */
function replace(box: Box, start: number, end: number, value: string) {
  const caret = caretOf(box), after = caret >= end ? caret + value.length - (end - start) : start + value.length;
  box.focus();
  if (isField(box)) {
    box.setSelectionRange(start, end);
    if (!document.execCommand("insertText", false, value)) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(box), "value")?.set;
      setter?.call(box, box.value.slice(0, start) + value + box.value.slice(end));
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
    box.setSelectionRange(after, after);
    return;
  }
  const range = rangeIn(box, start, end), sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  if (!document.execCommand("insertText", false, value)) {
    range.deleteContents();
    range.insertNode(document.createTextNode(value));
    box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
  }
  const back = rangeIn(box, after, after);
  sel?.removeAllRanges();
  sel?.addRange(back);
}
// A press on the list is the list's alone: boxes that close on a press anywhere else (a rig name, a layer rename) stay open. Listened to
// before anything else can be (when this file loads), so it comes first.
if (typeof window !== "undefined") for (const type of ["pointerdown", "mousedown"]) window.addEventListener(type, (event) => {
  if (event.target instanceof Element && event.target.closest(".cb-spell-list")) { event.preventDefault(); event.stopImmediatePropagation(); }
}, true);
const highlights = () => (typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Map<string, unknown> }).highlights : null);
const HighlightOf = () => (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;

export default function SpellAssist() {
  const [list, setList] = useState<List | null>(null);
  const [active, setActive] = useState(-1);
  const [marks, setMarks] = useState<Marks | null>(null);
  const markRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<List | null>(null);
  const activeRef = useRef(-1);
  const current = useRef<Box | null>(null);
  listRef.current = list;
  activeRef.current = active;

  useEffect(() => {
    let timer = 0, lastInput = 0, applying = false, dismissed = "";
    const close = () => { setList(null); setActive(-1); };
    const clearMarks = () => { setMarks(null); highlights()?.delete("cb-spell"); };
    /** Underlines and the list for the box with the cursor. typing: the word being typed is not judged before it is finished. */
    const check = (box: Box, how: "typing" | "settled" | "menu"): boolean => {
      if (current.current !== box) return false;
      const text = textOf(box), caret = caretOf(box), words = wordsOf(text);
      const typingAt = how === "typing" ? words.find((w) => w.end === caret) : undefined;
      const bad = words.filter((w) => !isKnown(w.word) && !(typingAt === w && startsAWord(w.word)));
      if (isField(box)) setMarks(bad.length ? { box, text, bad } : null);
      else {
        const Highlight = HighlightOf(), store = highlights();
        if (Highlight && store) { if (bad.length) store.set("cb-spell", new Highlight(...bad.map((w) => rangeIn(box, w.start, w.end)))); else store.delete("cb-spell"); }
      }
      let at = words.find((w) => w.start <= caret && caret <= w.end);
      if (!at) at = [...words].reverse().find((w) => w.end <= caret && caret - w.end <= 2);
      // While typing, only a word already finished opens the list.
      const word = at && bad.includes(at) && !(how === "typing" && at.end === caret) ? at : undefined;
      const names = how === "menu" ? [] : (providers.get(box)?.(text) || []).filter((name) => name !== text).slice(0, 5);
      const showWord = word && (how === "menu" || `${word.start}:${word.word}` !== dismissed) ? word : undefined;
      const shownNames = dismissed === "names" ? [] : names;
      if (!showWord && !shownNames.length) { close(); return false; }
      const anchor = isField(box) ? box.getBoundingClientRect() : showWord ? rangeIn(box, showWord.start, showWord.end).getBoundingClientRect() : box.getBoundingClientRect();
      setList({ box, start: showWord?.start ?? 0, end: showWord?.end ?? 0, word: showWord?.word ?? "", fixes: showWord ? suggest(showWord.word) : [], names: shownNames, anchor });
      setActive(-1);
      return true;
    };
    const later = (box: Box, ms: number, how: "typing" | "settled") => { window.clearTimeout(timer); timer = window.setTimeout(() => check(box, how), ms); };

    const onFocus = (event: FocusEvent) => {
      const box = checkable(event.target);
      if (!box) return;
      current.current = box;
      dismissed = "";
      box.spellcheck = false; // the system's own red lines would double ours
      void loadMemory().then((memory) => addOwnWords(memory.words));
      void loadSpelling().then(() => { if (current.current === box) check(box, "settled"); });
      check(box, "settled");
    };
    const onBlur = (event: FocusEvent) => {
      const box = current.current;
      if (!box || event.target !== box) return;
      window.setTimeout(() => {
        if (document.activeElement === box) return;
        if (current.current === box) current.current = null;
        close();
        clearMarks();
      }, 0);
    };
    const onInput = (event: Event) => {
      const box = current.current;
      if (!box || (event.target !== box && !box.contains(event.target as Node))) return;
      lastInput = Date.now();
      dismissed = "";
      if (applying) { check(box, "settled"); return; }
      const data = (event as InputEvent).data;
      const letter = typeof data === "string" && /^[A-Za-zÀ-ɏ'’]+$/.test(data);
      check(box, letter ? "typing" : "settled");
      later(box, 700, "settled");
    };
    const onSelection = () => {
      const box = current.current;
      if (!box || Date.now() - lastInput < 400) return;
      later(box, 250, "settled");
    };
    const choose = (item: Item) => {
      const now = listRef.current;
      if (!now) return;
      applying = true;
      try {
        if (item.kind === "fix") replace(now.box, now.start, now.end, item.value);
        else if (item.kind === "name") replace(now.box, 0, textOf(now.box).length, item.value);
        else { addOwnWords([item.value]); void addWord(item.value); }
      } finally { applying = false; }
      if (item.kind === "name") { dismissed = "names"; close(); }
      check(now.box, "settled");
    };
    const itemsOf = (now: List): Item[] => [...now.fixes.map((value) => ({ kind: "fix" as const, value })), ...now.names.map((value) => ({ kind: "name" as const, value })), ...(now.word ? [{ kind: "add" as const, value: now.word }] : [])];
    const onKey = (event: KeyboardEvent) => {
      const now = listRef.current;
      if (!now || document.activeElement !== now.box || event.isComposing) return;
      const items = itemsOf(now), at = activeRef.current;
      const stop = () => { event.preventDefault(); event.stopPropagation(); };
      if (event.key === "ArrowDown") { stop(); setActive((at + 1) % items.length); }
      else if (event.key === "ArrowUp" && at >= 0) { stop(); setActive(at - 1); }
      else if (event.key === "Enter" && at >= 0) { stop(); choose(items[at]); }
      else if (event.key === "Escape") { stop(); dismissed = now.word ? `${now.start}:${now.word}` : "names"; close(); }
    };
    const onMenu = (event: MouseEvent) => {
      const box = current.current;
      if (!box || !(event.target instanceof Node) || !box.contains(event.target) && event.target !== box) return;
      dismissed = "";
      if (check(box, "menu")) event.preventDefault();
    };
    const onRefresh = () => { if (current.current) check(current.current, "settled"); };
    const onPick = (event: Event) => { const item = (event as CustomEvent<Item>).detail; if (item) choose(item); };
    const off = onMemory((memory) => addOwnWords(memory.words));
    document.addEventListener("focusin", onFocus, true);
    document.addEventListener("focusout", onBlur, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("selectionchange", onSelection);
    document.addEventListener("contextmenu", onMenu, true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("cb-suggestions", onRefresh);
    window.addEventListener("cb-spell-pick", onPick);
    // A box that already has the cursor when this mounts.
    if (document.activeElement) onFocus({ target: document.activeElement } as unknown as FocusEvent);
    return () => {
      off();
      window.clearTimeout(timer);
      document.removeEventListener("focusin", onFocus, true);
      document.removeEventListener("focusout", onBlur, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("selectionchange", onSelection);
      document.removeEventListener("contextmenu", onMenu, true);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("cb-suggestions", onRefresh);
      window.removeEventListener("cb-spell-pick", onPick);
    };
  }, []);

  // The list of corrections goes with its box when that moves (a dialog dragged by its title bar).
  useEffect(() => {
    if (!list) return;
    let frame = 0;
    const from = list.box.getBoundingClientRect();
    const follow = () => {
      const now = list.box.getBoundingClientRect(), x = now.left - from.left, y = now.top - from.top;
      if (x || y) { const a = list.anchor; setList({ ...list, anchor: new DOMRect(a.x + x, a.y + y, a.width, a.height) }); return; }
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [list]);

  // The red lines follow the box (it may move, scroll its text, or change size).
  useEffect(() => {
    if (!marks) return;
    let frame = 0;
    const follow = () => {
      const el = markRef.current, box = marks.box;
      if (el) {
        const r = box.getBoundingClientRect(), inner = el.firstElementChild as HTMLElement | null;
        el.style.left = `${r.left}px`; el.style.top = `${r.top}px`; el.style.width = `${r.width}px`; el.style.height = `${r.height}px`;
        if (inner) inner.style.transform = `translate(${-box.scrollLeft}px, ${-box.scrollTop}px)`;
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [marks]);

  if (typeof document === "undefined") return null;
  const items: Item[] = list ? [...list.fixes.map((value) => ({ kind: "fix" as const, value })), ...list.names.map((value) => ({ kind: "name" as const, value })), ...(list.word ? [{ kind: "add" as const, value: list.word }] : [])] : [];
  let listStyle: CSSProperties | undefined;
  if (list) {
    const height = items.length * 27 + (list.names.length && list.fixes.length ? 20 : 0) + 12;
    const foot = document.querySelector(".cb-rig-foot")?.getBoundingClientRect().top ?? window.innerHeight;
    const below = list.anchor.bottom + 4, up = below + height > Math.min(window.innerHeight - 6, foot - 4) && list.anchor.top - height - 4 > 0;
    const left = Math.max(6, Math.min(list.anchor.left, window.innerWidth - 240));
    listStyle = up ? { left, bottom: window.innerHeight - list.anchor.top + 4 } : { left, top: below };
  }
  const markStyle = (() => {
    if (!marks) return undefined;
    const cs = getComputedStyle(marks.box), area = marks.box instanceof HTMLTextAreaElement;
    const overflow = !area && marks.box.scrollWidth > marks.box.clientWidth + 1;
    return {
      outer: { font: cs.font, letterSpacing: cs.letterSpacing, paddingTop: cs.paddingTop, paddingRight: cs.paddingRight, paddingBottom: cs.paddingBottom, paddingLeft: cs.paddingLeft,
        borderTopWidth: cs.borderTopWidth, borderRightWidth: cs.borderRightWidth, borderBottomWidth: cs.borderBottomWidth, borderLeftWidth: cs.borderLeftWidth,
        display: area ? "block" : "flex", alignItems: "center", textTransform: cs.textTransform as CSSProperties["textTransform"] } as CSSProperties,
      inner: { width: "100%", textAlign: (overflow ? "left" : cs.textAlign) as CSSProperties["textAlign"], whiteSpace: area ? "pre-wrap" : "pre", overflowWrap: area ? "break-word" : "normal", lineHeight: area ? cs.lineHeight : "normal" } as CSSProperties,
    };
  })();
  return createPortal(<>
    {marks && markStyle ? (
      <div ref={markRef} className="cb-spell-marks" style={markStyle.outer} aria-hidden="true">
        <div style={markStyle.inner}>{(() => {
          const out: React.ReactNode[] = [];
          let at = 0;
          marks.bad.forEach((w, i) => { out.push(marks.text.slice(at, w.start)); out.push(<span key={i} className="cb-spell-bad">{marks.text.slice(w.start, w.end)}</span>); at = w.end; });
          out.push(marks.text.slice(at) || "​");
          return out;
        })()}</div>
      </div>
    ) : null}
    {list && items.length ? (
      <div className="cb-spell-list" role="listbox" aria-label="Spelling" style={listStyle} data-nospell onMouseDown={(event) => event.preventDefault()}>
        {list.word && !list.fixes.length ? <div className="cb-spell-none">No suggestions</div> : null}
        {items.map((item, i) => {
          const head = item.kind === "name" && i === list.fixes.length && list.fixes.length ? <div key="head" className="cb-spell-head">Names</div> : null;
          return [head, (
            <button key={`${item.kind}:${item.value}`} type="button" role="option" aria-selected={i === active} className={`cb-spell-${item.kind}`}
              onMouseEnter={() => setActive(i)} onClick={() => window.dispatchEvent(new CustomEvent("cb-spell-pick", { detail: item }))}>
              {item.kind === "add" ? <>Add “{item.value}” to dictionary</> : item.value}
            </button>
          )];
        })}
      </div>
    ) : null}
  </>, document.body);
}
