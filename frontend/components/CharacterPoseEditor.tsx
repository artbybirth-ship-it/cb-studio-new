"use client";

/**
 * Character Pose editor (the user's "Character pose editor" design, 2026-12-12): opened with Edit on a pose card in the library.
 * Character / Pose Name / Code Name ("01SJ": the pose's number and the character's name code), the pose's library picture (Add thumbnail
 * from the computer, Auto thumbnail = another frame of the pose at each click), Delete pose from Library (after a warning), Save (stays
 * open: "Saved" until something changes or another pose is chosen), and the character's other poses below to edit them too.
 *
 * Names are saved through Auto rig's name code (lib/rig.ts, setRigCode on the server): the real folders are renamed, every scene is updated,
 * all or nothing. Pictures: lib/poseThumbs.ts. Positions are the design's own (its units, scaled to the screen: --u in globals.css).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { api } from "@/lib/api";
import { useEscClose } from "@/lib/escClose";
import type { Html5CharacterLibraryAction, Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { autoCode, withCode, withoutEnding, type CodeChange } from "@/lib/rig";
import { colourKeyOf, playPoseOnce, poseDrawing, poseFrameImage, savedThumbOf, type PoseDrawing } from "@/lib/poseThumbs";
import CharacterThumb from "./CharacterThumb";

// While it is open the keys are its own: none reaches the editor's shortcuts (typing in its boxes still types).
let open: { box: () => HTMLElement | null; enter: () => void; escape: () => void } | null = null;
if (typeof window !== "undefined") window.addEventListener("keydown", (event) => {
  if (!open) return;
  const target = event.target as HTMLElement | null, inside = Boolean(target && open.box()?.contains(target));
  event.stopImmediatePropagation();
  if (event.key === "Escape") { event.preventDefault(); open.escape(); }
  else if (event.key === "Enter" && inside && target instanceof HTMLInputElement) { event.preventDefault(); if (!event.repeat) open.enter(); }
  else if (!(inside && (target instanceof HTMLInputElement || target instanceof HTMLButtonElement)) && event.key !== "Tab") event.preventDefault();
}, true);

const pad = (n: number) => String(n).padStart(2, "0");
const CODE_NAME = /^\s*(\d{1,3})\s*([A-Za-z]{2,4})\s*$/;
/** A box at the design's position (its units: the dialog is 420.62 × 543.11). */
const at = (x: number, y: number, w?: number, h?: number): CSSProperties => ({
  left: `calc(${x} * var(--u))`, top: `calc(${y} * var(--u))`,
  ...(w != null ? { width: `calc(${w} * var(--u))` } : {}), ...(h != null ? { height: `calc(${h} * var(--u))` } : {}),
});

type Fields = { character: string; pose: string; code: string };
type Picture = { image: string; kind: "frame" | "custom"; frame?: number };
type Ask =
  | { kind: "name"; then: () => void }
  | { kind: "delete"; scenes: number | null }
  | { kind: "leave"; then: () => void };

/** What the boxes show for a pose: the names without the code, and the code with the pose's number ("" when the character has no code). */
function fieldsOf(character: Html5CharacterLibraryCharacter, action: Html5CharacterLibraryAction): Fields {
  const rig = character.rig;
  if (!rig?.code) return { character: character.name, pose: action.actionName, code: "" };
  const no = rig.poses?.[action.id]?.no || character.actions.indexOf(action) + 1;
  return { character: rig.plainName || withoutEnding(character.name), pose: withoutEnding(action.actionName), code: `${pad(no)}${rig.code}` };
}

export default function CharacterPoseEditor({ characterId, actionId: firstActionId, characters, onRename, onChanged, onClose }: {
  characterId: string;
  actionId: string;
  characters: Html5CharacterLibraryCharacter[];
  /** Renames the character and its poses (saves the scene first, then the library); a message when it could not be done. */
  onRename: (character: Html5CharacterLibraryCharacter, change: CodeChange) => Promise<string | null>;
  /** The library changed here (a picture, a deleted pose): read it again. */
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const character = characters.find((item) => item.id === characterId) || null;
  const [actionId, setActionId] = useState(firstActionId);
  const action = character?.actions.find((item) => item.id === actionId) || null;
  const saved = useMemo(() => (character && action ? fieldsOf(character, action) : { character: "", pose: "", code: "" }), [character, action]);
  const [fields, setFields] = useState<Fields>(saved);
  const [picture, setPicture] = useState<Picture | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  // Another pose: its own names, no picture waiting, Save again.
  const shownFor = useRef(actionId);
  useEffect(() => {
    if (shownFor.current === actionId) return;
    shownFor.current = actionId;
    setFields(saved); setPicture(null); setStatus("idle"); setError("");
  }, [actionId, saved]);
  const takenCodes = useMemo(() => characters.filter((item) => item.id !== characterId && item.rig?.code).map((item) => item.rig!.code), [characters, characterId]);
  const suggestedCode = useMemo(() => (character && action ? `${pad(character.actions.indexOf(action) + 1)}${autoCode(fields.character || character.name, takenCodes)}` : ""), [character, action, fields.character, takenCodes]);
  const namesChanged = fields.character.trim() !== saved.character || fields.pose.trim() !== saved.pose || fields.code.trim().toUpperCase() !== saved.code;
  const dirty = namesChanged || Boolean(picture);

  // ---- the pose drawn natively (preview on hover, Auto thumbnail)
  const [drawing, setDrawing] = useState<PoseDrawing | null | "none">(null);
  const rules = character?.colorReplacements;
  useEffect(() => {
    if (!action) return;
    let alive = true;
    setDrawing(null);
    void poseDrawing(action, rules).then((found) => { if (alive) setDrawing(found || "none"); }, () => { if (alive) setDrawing("none"); });
    return () => { alive = false; };
  }, [action?.id, action?.assetUrl, colourKeyOf(rules)]); // eslint-disable-line react-hooks/exhaustive-deps

  const playCanvas = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(false);
  const ready = drawing && drawing !== "none" ? drawing : null;
  const startPlay = () => { if (ready) setPlaying(true); };
  const endPlay = () => setPlaying(false);
  // Plays once in the canvas shown over the picture, then the picture again.
  useEffect(() => {
    const canvas = playCanvas.current;
    if (!playing || !ready || !canvas) return;
    return playPoseOnce(ready, canvas, () => setPlaying(false));
  }, [playing, ready]);
  // Pointed at before the pose was ready: it plays once it is.
  const hovered = useRef(false);
  useEffect(() => { if (hovered.current && ready) setPlaying(true); }, [ready]);

  const lastFrame = useRef(-1);
  const autoThumbnail = () => {
    if (!drawing || drawing === "none") return;
    endPlay();
    const frames = drawing.length;
    // Each click shows another picture: frames that hold the same drawing as the one shown are skipped (a few tries).
    let frame = 0;
    let image = "";
    for (let tries = 0; tries < 8; tries += 1) {
      frame = Math.floor(Math.random() * frames);
      if (frames > 1 && frame === lastFrame.current) frame = (frame + 1 + Math.floor(Math.random() * (frames - 1))) % frames;
      image = poseFrameImage(drawing, frame, "picked");
      if (frames < 2 || image !== picture?.image) break;
    }
    lastFrame.current = frame;
    setPicture({ image, kind: "frame", frame });
    setStatus("idle"); setError("");
  };
  const addThumbnail = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      const url = URL.createObjectURL(file);
      const image = new Image();
      await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error("bad")); image.src = url; });
      // Kept as a PNG the size of a pose (720 × 960), the picture whole in it.
      const canvas = document.createElement("canvas");
      canvas.width = 720; canvas.height = 960;
      const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height;
      const s = Math.min(canvas.width / w, canvas.height / h);
      canvas.getContext("2d")!.drawImage(image, (canvas.width - w * s) / 2, (canvas.height - h * s) / 2, w * s, h * s);
      URL.revokeObjectURL(url);
      endPlay();
      setPicture({ image: canvas.toDataURL("image/png"), kind: "custom" });
      setStatus("idle");
    } catch { setError("That file could not be read as a picture."); }
  };

  // ---- Save
  const buildChange = (): CodeChange | string => {
    if (!character || !action) return "This pose is no longer in the library.";
    const name = fields.character.replace(/\s+/g, " ").trim(), pose = fields.pose.replace(/\s+/g, " ").trim();
    if (!name) return "Type the character's name.";
    if (!pose) return "Type the pose's name.";
    const typed = fields.code.trim() || (character.rig?.code ? "" : suggestedCode);
    const found = CODE_NAME.exec(typed);
    if (!found) return "Code Name is the pose's number and 2 to 4 letters, like 01SJ.";
    const no = Number(found[1]), code = found[2].toUpperCase();
    if (!no) return "The pose's number starts at 01.";
    const owner = characters.find((item) => item.id !== character.id && item.rig?.code === code);
    if (owner) return `${owner.name} already has the code ${code}.`;
    // The other poses keep their names and numbers (a character without a code gets Auto rig's names, as when it is rigged).
    const fresh = withCode(character, code);
    const poses = character.actions.map((item, index) => {
      if (item.id === action.id) return { id: item.id, no, plain: pose, name: `${pose} ${pad(no)}${code}` };
      if (!character.rig?.code) return fresh.poses[index];
      const keep = withoutEnding(item.actionName), keepNo = character.rig.poses?.[item.id]?.no || index + 1;
      return { id: item.id, no: keepNo, plain: keep, name: `${keep} ${pad(keepNo)}${code}` };
    });
    const twice = poses.find((item, index) => poses.findIndex((other) => other.no === item.no) !== index);
    if (twice) return `Another pose already has the number ${pad(twice.no)}.`;
    return { characterId: character.id, rigCode: code, name: `${name} ${code}`, plainName: name, poses };
  };

  const save = useCallback(async (confirmedName = false): Promise<boolean> => {
    if (!character || !action || status === "saving") return false;
    if (!dirty) { setStatus("saved"); return true; }
    let change: CodeChange | null = null;
    if (namesChanged) {
      const built = buildChange();
      if (typeof built === "string") { setError(built); return false; }
      change = built;
      if (!confirmedName && fields.character.trim() !== saved.character) {
        return new Promise<boolean>((resolve) => setAsk({ kind: "name", then: () => { void save(true).then(resolve); } }));
      }
    }
    setStatus("saving"); setError("");
    try {
      if (picture && character.libraryPackageId) {
        await api.setPoseThumb(character.libraryPackageId, character.id, action.id, { image: picture.image, kind: picture.kind, ...(picture.frame != null ? { frame: picture.frame } : {}), colors: colourKeyOf(rules) });
      }
      if (change) {
        const problem = await onRename(character, change);
        if (problem) { setError(problem); setStatus("idle"); if (picture) { setPicture(null); await onChanged(); } return false; }
      } else await onChanged();
      // Another pose was chosen while this one was saving: that pose has its own names and its own Save.
      if (shownFor.current !== action.id) return true;
      setPicture(null);
      setFields((now) => ({ character: now.character.replace(/\s+/g, " ").trim(), pose: now.pose.replace(/\s+/g, " ").trim(), code: change ? `${pad(change.poses.find((p) => p.id === action.id)!.no)}${change.rigCode}` : now.code }));
      setStatus("saved");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save.");
      setStatus("idle");
      return false;
    }
  }, [character, action, status, dirty, namesChanged, fields, saved, picture, rules, onRename, onChanged]); // eslint-disable-line react-hooks/exhaustive-deps

  // The boxes take the saved names once the library has them (no stray "Save" after a rename).
  useEffect(() => {
    if (status === "saved" && !picture) setFields(saved);
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- leaving (Close, ×, Esc, another pose) with changes not saved
  const leave = (then: () => void) => {
    if (ask) return;
    if (dirty && status !== "saving") setAsk({ kind: "leave", then }); else then();
  };
  const choosePose = (id: string) => { if (id !== actionId) leave(() => setActionId(id)); };
  const close = () => leave(onClose);

  // ---- Delete pose from Library
  const askDelete = async () => {
    if (!character?.libraryPackageId || !action) return;
    setAsk({ kind: "delete", scenes: null });
    try {
      const { scenes } = await api.removePose(character.libraryPackageId, character.id, action.id, true);
      setAsk((now) => (now?.kind === "delete" ? { kind: "delete", scenes } : now));
    } catch (cause) { setAsk(null); setError(cause instanceof Error ? cause.message : "Could not check the pose."); }
  };
  const deletePose = async () => {
    if (!character?.libraryPackageId || !action) return;
    const index = character.actions.indexOf(action);
    const next = character.actions[index + 1] || character.actions[index - 1] || null;
    setAsk(null); setStatus("saving"); setError("");
    try {
      await api.removePose(character.libraryPackageId, character.id, action.id);
      await onChanged();
      if (next) { shownFor.current = ""; setActionId(next.id); } else onClose();
      setStatus("idle");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not delete the pose."); setStatus("idle"); }
  };

  // ---- keys
  const keys = useRef({ enter: () => {}, escape: () => {} });
  keys.current = {
    enter: () => { if (!ask) void save(); },
    escape: () => { if (ask) setAsk(null); else close(); },
  };
  useEscClose(true, () => keys.current.escape());
  useEffect(() => {
    const mine = { box: () => box.current, enter: () => keys.current.enter(), escape: () => keys.current.escape() };
    open = mine;
    return () => { if (open === mine) open = null; };
  }, []);

  // The pose went away (deleted elsewhere): the next one, or close.
  useEffect(() => {
    if (!character) { onClose(); return; }
    if (!action && character.actions.length) { shownFor.current = ""; setActionId(character.actions[0].id); }
  }, [character, action, onClose]);
  // The strip's own scrollbar (the design's; the system's hides itself on a Mac): its thumb follows the strip, and drags it.
  const [bar, setBar] = useState({ at: 0, size: 1 });
  const measureBar = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    const size = el.scrollWidth > 0 ? Math.min(1, el.clientWidth / el.scrollWidth) : 1, room = el.scrollWidth - el.clientWidth;
    setBar({ size, at: room > 0 ? el.scrollLeft / room : 0 });
  }, []);
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    measureBar();
    const observer = new ResizeObserver(measureBar);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureBar, actionId, character?.actions.length]);
  const dragBar = (event: React.PointerEvent<HTMLElement>) => {
    const el = strip.current, track = event.currentTarget.parentElement;
    if (!el || !track) return;
    event.preventDefault();
    const startX = event.clientX, startLeft = el.scrollLeft, perPixel = el.scrollWidth / track.clientWidth;
    const move = (e: PointerEvent) => { el.scrollLeft = startLeft + (e.clientX - startX) * perPixel; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  if (!character || !action) return null;

  const others = character.actions.filter((item) => item.id !== action.id);
  // Prev / next go by the poses' numbers (01KL, 02KL…); a character without a code, by the library's order.
  const numberOf = (item: Html5CharacterLibraryAction) => character.rig?.poses?.[item.id]?.no || character.actions.indexOf(item) + 1;
  const inOrder = [...character.actions].sort((a, b) => numberOf(a) - numberOf(b));
  const place = inOrder.findIndex((item) => item.id === action.id);
  const before = inOrder[place - 1], after = inOrder[place + 1];
  const scrollStrip = (direction: number) => {
    const el = strip.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth, behavior: "smooth" });
  };
  const edit = (key: keyof Fields) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = key === "code" ? event.target.value.replace(/[^0-9a-z]/gi, "").toUpperCase().slice(0, 7) : event.target.value;
    setFields((now) => ({ ...now, [key]: value }));
    setStatus("idle"); setError("");
  };
  const busy = status === "saving";
  const hasPicture = Boolean(picture) || Boolean(savedThumbOf(action, rules)) || drawing !== "none";

  return (
    <div className="cb-pose-editor-backdrop" onPointerDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div ref={box} className="cb-pose-editor" role="dialog" aria-modal="true" aria-label="Character Pose editor" tabIndex={-1}>
        <header className="cb-pe-head" style={at(0, 0, 420.62, 34.6)}>
          <button type="button" className="cb-pe-x" aria-label="Close" title="Close (Esc)" onClick={close} style={at(22.7, 6.8, 21, 21)}>
            <svg viewBox="0 0 21 21" aria-hidden="true"><path d="M5 5l11 11M16 5L5 16" /></svg>
          </button>
          <h2>Character Pose editor</h2>
        </header>

        {([["Character", "character", 56.6], ["Pose Name", "pose", 101.1], ["Code Name", "code", 145.6]] as const).map(([label, key, y]) => (
          <label key={key} className="cb-pe-field">
            <span className="cb-pe-label" style={at(0, y, 84, 25.33)}>{label}</span>
            <input className="cb-pe-input" style={at(88.36, y, 145.2, 25.33)} value={fields[key]} onChange={edit(key)} disabled={busy}
              spellCheck={false} autoComplete="off" maxLength={key === "code" ? 7 : 120}
              placeholder={key === "code" && !character.rig?.code ? suggestedCode : undefined}
              title={key === "code" ? "The pose's number and the character's name code (2 to 4 letters). The letters are the same for all its poses." : undefined} />
          </label>
        ))}

        <button type="button" className="cb-pe-btn cb-pe-add" style={at(18.9, 194.85, 104.66, 23.64)} disabled={busy} onClick={() => fileInput.current?.click()} title="Choose a picture on this computer for this pose">
          <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0.6v10.8M0.6 6h10.8" /></svg>Add thumbnail
        </button>
        <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" hidden onChange={(event) => { void addThumbnail(event.target.files?.[0]); event.target.value = ""; }} />
        <button type="button" className="cb-pe-btn" style={at(136.9, 194.85, 92.66, 23.64)} disabled={busy || !drawing || drawing === "none"} onClick={autoThumbnail}
          title={drawing === "none" ? "This pose cannot be drawn here (no Animate file)" : "A frame of the pose's animation: click again for another one, then Save"}>
          {drawing ? "Auto thumbnail" : "Loading…"}
        </button>
        <button type="button" className="cb-pe-btn" style={at(18.9, 236.88, 124.66, 23.64)} disabled={busy || character.actions.length <= 1} onClick={() => void askDelete()}
          title={character.actions.length <= 1 ? "The character's only pose: delete the whole character instead" : "Delete this pose from the library permanently"}>Delete pose from Library</button>
        <button type="button" className={`cb-pe-btn${status === "saved" ? " cb-pe-saved" : ""}`} style={at(155.9, 236.88, 73.66, 23.64)} disabled={busy} onClick={() => void save()}
          data-state={status}>{busy ? "Saving…" : status === "saved" ? "Saved" : "Save"}</button>

        <div className="cb-pe-preview" style={at(249.79, 56.98, 146.77, 204.23)} onPointerEnter={() => { hovered.current = true; startPlay(); }} onPointerLeave={() => { hovered.current = false; endPlay(); }}
          title={drawing && drawing !== "none" ? "Point at it to play the pose once" : undefined}>
          <div className="cb-pe-picture" style={{ visibility: playing ? "hidden" : "visible" }}>
            {picture ? <img src={picture.image} alt={`${action.actionName} (not saved yet)`} /> : hasPicture ? <CharacterThumb thumbUrl={action.thumbUrl} label={action.actionName} /> : null}
          </div>
          {playing && <canvas ref={playCanvas} width={360} height={480} />}
          {picture && <span className="cb-pe-unsaved">Not saved</span>}
        </div>

        <button type="button" className="cb-pe-btn cb-pe-step" style={at(250.2, 268.2, 42.6, 15.6)} disabled={busy || !before}
          onClick={() => before && choosePose(before.id)} title={before ? `Edit ${before.actionName}` : "This is the first pose"}>Prev</button>
        <button type="button" className="cb-pe-btn cb-pe-step" style={at(352.6, 268.2, 42.6, 15.6)} disabled={busy || !after}
          onClick={() => after && choosePose(after.id)} title={after ? `Edit ${after.actionName}` : "This is the last pose"}>next</button>

        {error && <p className="cb-pe-error" role="alert" style={at(18.9, 266.5, 230, 18)}>{error}</p>}

        <div className="cb-pe-section" style={at(27, 283, 378.56, 16.7)}>
          <span>{saved.pose} Same library</span><i aria-hidden="true" />
        </div>

        <button type="button" className="cb-pe-arrow" aria-label="Earlier poses" onClick={() => scrollStrip(-1)} style={at(14.9, 379, 20, 30)}>
          <svg viewBox="0 0 20 30" aria-hidden="true"><path d="M15 5L5 15l10 10" /></svg>
        </button>
        <button type="button" className="cb-pe-arrow" aria-label="Later poses" onClick={() => scrollStrip(1)} style={at(385, 379, 20, 30)}>
          <svg viewBox="0 0 20 30" aria-hidden="true"><path d="M5 5l10 10L5 25" /></svg>
        </button>
        <div ref={strip} className="cb-pe-strip" style={at(26.53, 305, 364.23, 160)} onScroll={measureBar}>
          {others.map((item) => (
            <button key={item.id} type="button" className="cb-pe-pose" onClick={() => choosePose(item.id)} title={`Edit ${item.actionName}`}>
              <span className="cb-pe-pose-name">{item.actionName}</span>
              <span className="cb-pe-pose-card"><CharacterThumb thumbUrl={item.thumbUrl} label={item.actionName} /></span>
            </button>
          ))}
          {!others.length && <span className="cb-pe-empty">No other poses.</span>}
        </div>

        {bar.size < 1 && (
          <div className="cb-pe-bar" style={at(32.19, 474.99, 349.78, 10.03)}
            onPointerDown={(event) => { if (event.target === event.currentTarget) scrollStrip((event.nativeEvent.offsetX / event.currentTarget.clientWidth) < bar.at * (1 - bar.size) ? -1 : 1); }}>
            <span style={{ width: `${bar.size * 100}%`, left: `${bar.at * (1 - bar.size) * 100}%` }} onPointerDown={dragBar} />
          </div>
        )}
        <button type="button" className="cb-pe-btn" style={at(327.4, 502.19, 73.66, 23.64)} onClick={close}>Close</button>

        {ask && (
          <div className="cb-pe-ask" role="alertdialog" aria-modal="true">
            <div className="cb-pe-ask-box">
              {ask.kind === "name" && <>
                <p>Changing the character&rsquo;s name will be auto applied to all poses.</p>
                <div><button type="button" className="cb-pe-btn" onClick={() => setAsk(null)}>Cancel</button>
                  <button type="button" className="cb-pe-btn" autoFocus onClick={() => { const then = ask.then; setAsk(null); then(); }}>Change name</button></div>
              </>}
              {ask.kind === "delete" && <>
                <p>Delete <b>{action.actionName}</b> from the library permanently?</p>
                <p className="cb-pe-ask-note">{ask.scenes == null ? "Checking the scenes…" : ask.scenes === 0 ? "No scene uses it." : `It is used in ${ask.scenes} scene${ask.scenes === 1 ? "" : "s"}: ${ask.scenes === 1 ? "that scene" : "those scenes"} will show it as missing.`} This cannot be undone.</p>
                <div><button type="button" className="cb-pe-btn" autoFocus onClick={() => setAsk(null)}>Cancel</button>
                  <button type="button" className="cb-pe-btn cb-pe-danger" disabled={ask.scenes == null} onClick={() => void deletePose()}>Delete pose</button></div>
              </>}
              {ask.kind === "leave" && <>
                <p>Save the changes to <b>{saved.pose || action.actionName}</b>?</p>
                <div><button type="button" className="cb-pe-btn" onClick={() => { const then = ask.then; setAsk(null); setPicture(null); setFields(saved); then(); }}>Don&rsquo;t save</button>
                  <button type="button" className="cb-pe-btn" onClick={() => setAsk(null)}>Cancel</button>
                  <button type="button" className="cb-pe-btn" autoFocus onClick={() => { const then = ask.then; setAsk(null); void save().then((ok) => { if (ok) then(); }); }}>Save</button></div>
              </>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
