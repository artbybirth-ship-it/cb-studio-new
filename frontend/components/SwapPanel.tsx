"use client";

/**
 * Swap (the user's Swap.svg, 26 Dec 2026). A picked part (inside a pose) or a picked character (on the scene) shows the round Swap button
 * beside its box; the button opens this panel over the right of the window: a back arrow (closes), "Search your part here", the character's
 * own choices in rows of five cards (their own scroll bar), then "From other Characters" (their own scroll bar). A card of the upper section
 * plays its part's own animation while the pointer is on it, or with its play button (which keeps it playing), and is picked to swap. A card
 * of "From other Characters" does not play and does not swap: clicked, it fills the upper section with that character's own matching parts
 * (all its heads…), which then swap; it keeps a blue frame while shown, and the back arrow (Esc) goes back to the character's own parts
 * before it closes the panel (the user, 26 Dec 2026). The panel drags by its top strip and
 * its "From other Characters" line (DialogDragManager). Picking a card dims the panel and asks (the user's "Swap option" design, 26 Dec
 * 2026) "Current selection will Swap:" With Animation / Without Animation, Cancel / OK; for a part inside a pose also "Auto synchronize" and
 * "Match color against main." (Swap updated.svg, 28 Dec 2026). The choices are remembered for the next swap.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEscClose } from "@/lib/escClose";
import type { SwapPlayer } from "@/lib/swapParts";

export type SwapPanelCard = {
  key: string; label: string; thumb: string | null;
  /** Shown on the card; such a card can't be picked ("Not rigged", "In use"…). */
  note?: string;
  /** The part or pose in use now: outlined, not picked. */
  current?: boolean;
  /** More about the card (its pose, its character), on hover. */
  title?: string;
  disabled?: boolean;
  /** Plays the part's own animation on the card. */
  player?: SwapPlayer;
  /** A card of "From other Characters": the character whose matching parts it shows in the upper section. */
  characterId?: string;
};

/** What the "Swap" question was answered with. */
export type SwapChoices = {
  /** With Animation (the part plays its own animation) or Without (it holds its first drawing). */
  animation: boolean;
  /** Auto synchronize: its animation plays on across its layer's keyframes. */
  sync: boolean;
  /** Match color against main: it takes the colours of the part it replaces. */
  colours: boolean;
};
const SYNC_KEY = "cb-swap-synchronize", COLOURS_KEY = "cb-swap-match-colours";
/** A tick as it was left last time; ticked the first time. */
const savedTick = (key: string) => { try { return localStorage.getItem(key) !== "0"; } catch { return true; } };
/** Whether swapped parts take the main one's colours, as last ticked (what is swapped without the question goes by it too). */
export const matchColoursTicked = () => savedTick(COLOURS_KEY);
const saveTick = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? "1" : "0"); } catch { /* private window */ } };
const ANIMATION_KEY = "cb-swap-with-animation";
const savedAnimation = () => { try { return window.localStorage.getItem(ANIMATION_KEY) !== "0"; } catch { return true; } };
const saveAnimation = (on: boolean) => { try { window.localStorage.setItem(ANIMATION_KEY, on ? "1" : "0"); } catch { /* not remembered */ } };

/** The round Swap button (the SVG's "S" with two turning arrows). */
export function SwapIcon({ onClick, style, className = "", title = "Swap: put another head, hand… (or pose) in its place", letter = "S" }: { onClick: () => void; style?: React.CSSProperties; className?: string; title?: string; /** "L": the blue Lip Sync one. */ letter?: "S" | "L" }) {
  return (
    <button type="button" className={`cb-swap-button ${className}`} style={style} title={title} aria-label={letter === "L" ? "Lip Sync" : "Swap"}
      onPointerDown={(event) => { event.stopPropagation(); event.preventDefault(); }} onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); onClick(); }}>
      <svg viewBox="781 54.6 29 23.2" aria-hidden="true">
        <circle cx="795.56" cy="66.19" r="6.45" fill={letter === "L" ? "#0567df" : "#535353"} />
        <path d="M784.71,67.51c-.05-.43-.08-.88-.08-1.32,0-6.03,4.91-10.93,10.93-10.93,2.72,0,5.32,1,7.33,2.82l-.43.47c-1.9-1.71-4.34-2.65-6.9-2.65-5.67,0-10.29,4.62-10.29,10.29,0,.42.03.84.08,1.25L784.71,67.51Z" />
        <polygon points="781.87 67.48 786.56 71.81 787.97 65.58 781.87 67.48" />
        <path d="M795.56,77.12c-2.71,0-5.31-1-7.32-2.81l.43-.48c1.89,1.71,4.34,2.65,6.89,2.65,5.68,0,10.3-4.61,10.3-10.29,0-.41-.03-.83-.08-1.24l.64-.08c.05.44.08.88.08,1.32C806.5,72.22,801.59,77.12,795.56,77.12Z" />
        <polygon points="809.25 64.91 804.57 60.58 803.16 66.8 809.25 64.91" />
        {letter === "L" ? <path fill="#fff" d="M793.85,62.95H794.65V68.7H797.75V69.4H793.85Z" />
          : <path fill="#fff" d="M793.91,67.57c.19.83.75,1.29,1.75,1.29,1.11,0,1.54-.53,1.54-1.2s-.32-1.11-1.69-1.44c-1.44-.36-2.01-.84-2.01-1.76s.66-1.69,2.08-1.69,2.1.88,2.18,1.69h-.68c-.13-.64-.54-1.13-1.53-1.13-.87,0-1.35.4-1.35,1.08s.4.92,1.57,1.21c1.83.45,2.13,1.18,2.13,1.98,0,1-.73,1.82-2.27,1.82-1.63,0-2.27-.92-2.4-1.85H793.91Z" />}
      </svg>
    </button>
  );
}

/** ⌘Z, ⌘⇧Z, ⌘Y (Ctrl on Windows). */
const isUndoKey = (event: React.KeyboardEvent) => (event.metaKey || event.ctrlKey) && !event.altKey && (event.code === "KeyZ" || event.code === "KeyY");

/** The part's own animation, played into a canvas over the card's picture while `on`. */
export function CardPlayer({ player, on }: { player: SwapPlayer; on: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!on || !canvas.current) return;
    const target = canvas.current;
    let frame = 0, last = 0, raf = 0;
    const tick = (now: number) => {
      if (now - last >= 1000 / player.fps) { last = now; player.draw(target, frame); frame = (frame + 1) % player.length; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [on, player]);
  return <canvas ref={canvas} className={`cb-swap-card-play ${on ? "on" : ""}`} width={200} height={260} aria-hidden="true" />;
}

/** `browse`: a card of "From other Characters" (no playing; clicked, it shows its character's parts above; `shown`: those are shown now). */
function Card({ card, onPick, browse = false, shown = false }: { card: SwapPanelCard; onPick: (card: SwapPanelCard) => void; browse?: boolean; shown?: boolean }) {
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  if (browse) card = { ...card, player: undefined };
  const off = browse ? Boolean(card.disabled) : card.disabled || Boolean(card.note) || card.current;
  const moves = Boolean(card.player && card.player.length > 1);
  return (
    <div role="button" tabIndex={off ? -1 : 0} aria-disabled={off || undefined} aria-pressed={browse ? shown : undefined}
      className={`cb-swap-card ${card.current || shown ? "current" : ""} ${off && !card.current ? "off" : ""}`}
      title={card.title || card.label} onClick={() => { if (!off) onPick(card); }}
      onKeyDown={(event) => { if (!off && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); onPick(card); } }}
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <span className="cb-swap-card-label">{card.label}</span>
      <span className="cb-swap-card-face">
        {card.thumb ? <img src={card.thumb} alt="" draggable={false} style={card.player && (hover || pinned) ? { visibility: "hidden" } : undefined} /> : <i className="cb-swap-card-wait" aria-hidden="true" />}
        {card.player && card.thumb && <CardPlayer player={card.player} on={hover || pinned} />}
        {card.note && <em className="cb-swap-card-note">{card.note}</em>}
        {card.player && card.thumb && (
          <button type="button" className={`cb-swap-card-playbutton ${pinned ? "on" : ""}`} aria-label={pinned ? "Stop" : "Play"}
            title={moves ? (pinned ? "Stop its animation" : "Play its animation (it also plays while the pointer is on the card)") : "This part has no animation of its own"}
            onClick={(event) => { event.stopPropagation(); setPinned((now) => !now); }}>
            {pinned
              ? <svg viewBox="0 0 10 10" aria-hidden="true"><rect x="2" y="2" width="2.2" height="6" /><rect x="5.8" y="2" width="2.2" height="6" /></svg>
              : <svg viewBox="0 0 10 10" aria-hidden="true"><polygon points="3,2 8.2,5 3,8" /></svg>}
          </button>
        )}
      </span>
    </div>
  );
}

function Cards({ cards, onPick, empty, browse = false, shown }: { cards: SwapPanelCard[]; onPick: (card: SwapPanelCard) => void; empty: string; browse?: boolean; shown?: string | null }) {
  if (!cards.length) return <div className="cb-swap-empty">{empty}</div>;
  return <div className="cb-swap-grid">{cards.map((card) => <Card key={card.key} card={card} onPick={onPick} browse={browse} shown={browse && Boolean(shown) && card.characterId === shown} />)}</div>;
}

const Tick = () => <svg viewBox="0 0 9.44 9.44"><polyline points="7.66 2.87 4.05 6.49 2.26 4.7" /></svg>;

/** "Current selection will Swap:" (the user's Swap updated design): With / Without Animation, the two ticks (parts only), Cancel / OK. */
function SwapAsk({ onOk, onCancel, partOptions }: { onOk: (choices: SwapChoices) => void; onCancel: () => void; partOptions: boolean | "colours" }) {
  const [animation, setAnimation] = useState(savedAnimation);
  const [sync, setSync] = useState(() => savedTick(SYNC_KEY));
  const [colours, setColours] = useState(() => savedTick(COLOURS_KEY));
  const ok = () => {
    saveAnimation(animation);
    if (partOptions === true) saveTick(SYNC_KEY, sync);
    if (partOptions) saveTick(COLOURS_KEY, colours);
    onOk({ animation, sync: partOptions === true && sync && animation, colours: Boolean(partOptions) && colours });
  };
  return (
    <div className="cb-swap-dim" onPointerDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div className={`cb-swap-ask ${partOptions === true ? "parts" : partOptions ? "colours" : ""}`} role="alertdialog" aria-label="Swap" onKeyDown={(event) => { if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); ok(); } }}>
        <div className="cb-swap-ask-title">
          <button type="button" className="cb-swap-ask-close" aria-label="Close" title="Close (Esc)" onClick={onCancel}>
            <svg viewBox="0 0 8 8" aria-hidden="true"><line x1="1" y1="1" x2="7" y2="7" /><line x1="7" y1="1" x2="1" y2="7" /></svg>
          </button>
          <span>Swap</span>
        </div>
        <p>Current selection will Swap:</p>
        <div className="cb-swap-ask-options" role="radiogroup" aria-label="Current selection will Swap">
          <label className={animation ? "on" : ""}>
            <input type="radio" name="cb-swap-animation" checked={animation} onChange={() => setAnimation(true)} />
            <i aria-hidden="true" /> With Animation
          </label>
          <label className={!animation ? "on" : ""}>
            <input type="radio" name="cb-swap-animation" checked={!animation} onChange={() => setAnimation(false)} />
            <i aria-hidden="true" /> Without Animation
          </label>
          {partOptions && <>
            {partOptions === true && <label className={`tick ${sync && animation ? "on" : ""} ${animation ? "" : "off"}`}
              title={animation ? "The part's animation plays on across the keyframes of its layer instead of starting again on each one" : "Without Animation the part holds one drawing: there is nothing to synchronize"}>
              <input type="checkbox" checked={sync && animation} disabled={!animation} onChange={(event) => setSync(event.target.checked)} />
              <i aria-hidden="true"><Tick /></i> Auto synchronize
            </label>}
            <label className={`tick ${colours ? "on" : ""}`} title="The new part takes the fill, stroke, shadow and light colours of the part it replaces">
              <input type="checkbox" checked={colours} onChange={(event) => setColours(event.target.checked)} />
              <i aria-hidden="true"><Tick /></i> Match color against main.
            </label>
          </>}
        </div>
        <div className="cb-swap-ask-buttons">
          <button type="button" className="cb-swap-cancel" onClick={onCancel}>Cancel</button>
          <button type="button" className="cb-swap-ok" autoFocus onClick={ok}>OK</button>
        </div>
      </div>
    </div>
  );
}

export default function SwapPanel({ own, others, busy, what, onPick, onClose, onUndo, onRedo, browsing = null, onBrowse, partOptions = true, ask = true, lowerTitle = "From other Characters", lowerEmpty = "Nothing here", hideLower = false, emptyText, wide = false }: {
  /** The upper section: the character's own choices, or, while `browsing`, the browsed character's. */
  own: SwapPanelCard[]; others: SwapPanelCard[];
  /** Still looking (files loading): said in the empty sections. */
  busy: boolean;
  /** The other character whose parts the upper section shows (its card's characterId), or null: the character's own. */
  browsing?: string | null;
  /** A card of "From other Characters" clicked (its characterId), or back to the character's own parts (null). */
  onBrowse?: (characterId: string | null) => void;
  /** What the character's own section would list, for its empty message ("No other poses of this character"). */
  what: string;
  onPick: (card: SwapPanelCard, choices: SwapChoices) => void;
  /** The question also offers Auto synchronize and Match color (a part inside a pose; not a whole character on the scene). "colours": Match color only (another character's whole arm). */
  partOptions?: boolean | "colours";
  /** False: a picked card is swapped at once, with no question (a picture has no animation to keep or not). */
  ask?: boolean;
  /** The lower section's title and what it says when empty; `hideLower`: there is none. */
  lowerTitle?: string; lowerEmpty?: string; hideLower?: boolean;
  /** Backgrounds: the cards lie flat, three to a row. */
  wide?: boolean;
  /** What the upper section says when empty. */
  emptyText?: string;
  onClose: () => void;
  /** ⌘Z / ⌘⇧Z (⌘Y) typed while the search box has the caret: the editor's Undo / Redo (a swap is undone with the panel still open). */
  onUndo?: () => void;
  onRedo?: () => void;
}) {
  const [search, setSearch] = useState("");
  const [asking, setAsking] = useState<SwapPanelCard | null>(null);
  const back = () => { if (browsing && onBrowse) onBrowse(null); else onClose(); };
  useEscClose(true, () => (asking ? setAsking(null) : back()));
  const browsedName = browsing ? others.find((card) => card.characterId === browsing)?.label || "this character" : "";
  const upper = useRef<HTMLDivElement>(null);
  // Another character's parts (or back to the own ones): from the top.
  useEffect(() => { upper.current?.scrollTo({ top: 0 }); }, [browsing]);
  const match = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (card: SwapPanelCard) => words.every((word) => `${card.label} ${card.title || ""}`.toLowerCase().includes(word));
  }, [search]);
  const pick = (card: SwapPanelCard) => { if (ask) setAsking(card); else onPick(card, { animation: true, sync: false, colours: false }); };
  const panel = useRef<HTMLDivElement>(null);
  // A press outside the panel (the stage, the timeline…) leaves it open: it closes with the back arrow or Esc, as the design has no other way.
  useEffect(() => { panel.current?.querySelector<HTMLInputElement>(".cb-swap-search input")?.focus({ preventScroll: true }); }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div ref={panel} className={`cb-swap-panel${wide ? " wide" : ""}`} role="dialog" aria-label="Swap" data-drag-box onPointerDown={(event) => event.stopPropagation()}
      // Keys typed here stay here (letters go to the search), except Undo / Redo, which go on to the editor.
      onKeyDown={(event) => { if (!isUndoKey(event)) event.stopPropagation(); }}>
      <div className="cb-swap-top" data-drag-handle>
        <button type="button" className="cb-swap-back" title={browsing ? "Back to the character's own parts (Esc)" : "Back (Esc)"} aria-label="Back" onClick={back}>
          <svg viewBox="0 0 24 10" aria-hidden="true"><line x1="3.6" y1="5" x2="21" y2="5" stroke="#b6b5b5" strokeWidth="1" /><polygon points="5.6 9.2 6.3 8.4 2.6 5 6.3 1.6 5.6 0.8 1.2 5" fill="#b6b5b5" /></svg>
        </button>
        <label className="cb-swap-search">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="6.6" cy="6.6" r="5" fill="none" stroke="#b6b5b5" strokeWidth="1.8" /><path d="M10.4 10.4l4 4" stroke="#b6b5b5" strokeWidth="2.4" strokeLinecap="round" /></svg>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your part here" aria-label="Search your part here"
            onKeyDown={(event) => {
              if (event.key === "Escape" && search) { event.stopPropagation(); event.nativeEvent.stopImmediatePropagation(); setSearch(""); }
              // The editor leaves keys typed into a text box alone: Undo / Redo are handed to it from here.
              if (isUndoKey(event)) { event.preventDefault(); event.stopPropagation(); if (event.shiftKey || event.code === "KeyY") onRedo?.(); else onUndo?.(); }
            }} />
        </label>
      </div>
      <div ref={upper} className="cb-swap-section cb-swap-own" data-browsing={browsing || undefined}>
        <Cards cards={own.filter(match)} onPick={pick} empty={busy ? "Looking…" : search ? "Nothing matches the search" : emptyText ? emptyText : browsing ? `No matching part in the poses of ${browsedName}` : `No other ${what}`} />
      </div>
      {!hideLower && <>
      <div className="cb-swap-divider" data-drag-handle><span>{lowerTitle}</span><i /></div>
      <div className="cb-swap-section cb-swap-others">
        <Cards cards={others.filter(match)} browse={Boolean(onBrowse)} shown={browsing} onPick={(card) => { if (!onBrowse) pick(card); else if (card.characterId && card.characterId !== browsing) onBrowse(card.characterId); }} empty={busy ? "Looking in the other characters…" : search ? "Nothing matches the search" : lowerEmpty} />
      </div>
      </>}
      {asking && <SwapAsk partOptions={partOptions} onCancel={() => setAsking(null)} onOk={(choices) => { const card = asking; setAsking(null); onPick(card, choices); }} />}
    </div>,
    document.body,
  );
}
