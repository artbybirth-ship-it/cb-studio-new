"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { loadedFrom } from "@/lib/native/loadDoc";
import { drawingOfItem, poseFrameImage, type PoseDrawing } from "@/lib/poseThumbs";
import { buildFlaPackage, openFla, posePreviews, safeFileName, type OpenedFla } from "@/lib/fla/importFla";
import { poseClassName } from "@/lib/fla/createjsWriter";
import { useEscClose } from "@/lib/escClose";
import { masterOf } from "@/lib/masterThumb";
import { MasterStar } from "./MasterThumbnailDialog";
import PanelClose from "./PanelClose";

/**
 * Import .fla: the file is read in the browser (no Adobe Animate needed). Every symbol on the
 * stage becomes a pose; the user names the character and each pose, unticks poses to leave out,
 * and Import uploads the package like an HTML5 export. If the file cannot be read here,
 * onFallback hands it to the old route (Adobe Animate in the desktop app).
 */
type Props = {
  file: File;
  /** Uploads the package; throws with a message to show if it fails. */
  onImport: (zip: File, extras: FlaImportExtras) => Promise<void>;
  onFallback: (file: File, reason: string) => void;
  onClose: () => void;
};
/** What is done once the package is in the library: the unused symbols left out, and the pictures chosen for poses. */
export type FlaImportExtras = {
  removed: string[];
  thumbs: Array<{ item: string; image: string; frame: number }>;
  /** The starred pose (its library item): the character's master thumbnail. */
  master: string | null;
  /** The .fla's own drawing, to tell which pose of the library is which symbol. */
  itemOfClass: (name: string) => string | null | undefined;
};
/** A library name as Animate shows it (the file writes some characters as codes). */
const readable = (name: string) => name.replace(/&#0*(\d+);?/g, (_, code: string) => String.fromCharCode(Number(code))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** library: the symbol's name in the .fla; name: what the user typed (edited) — until then an
 *  unnamed symbol shows "<character> 01", as the library names it. */
type Row = { item: string; library: string; generic: boolean; name: string; edited: boolean; include: boolean };

export default function ImportFlaDialog({ file, onImport, onFallback, onClose }: Props) {
  const [opened, setOpened] = useState<OpenedFla | null>(null);
  const [progress, setProgress] = useState(0);
  const [characterName, setCharacterName] = useState(() => safeFileName(file.name.replace(/\.fla$/i, "")));
  const [rows, setRows] = useState<Row[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [previewed, setPreviewed] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscClose(!busy, onClose);
  // Unused symbols: left out of the character's Library unless unticked.
  const [removeUnused, setRemoveUnused] = useState(true);
  const [listUnused, setListUnused] = useState(false);
  // Thumbnails chosen here (by library item); a pose without one keeps its first frame.
  const [thumbs, setThumbs] = useState<Record<string, { image: string; frame: number }>>({});
  const [drawing, setDrawing] = useState(false);
  const [starred, setStarred] = useState<string | null>(null); // the pose the user starred
  const source = useRef<ReturnType<typeof loadedFrom> | null>(null);
  const drawings = useRef(new Map<string, PoseDrawing | null>());
  /** Each click shows another frame of each of these poses (frames that look like the one shown are skipped, a few tries). */
  const autoThumbnail = async (items: string[]) => {
    if (!opened || drawing) return;
    setDrawing(true);
    try {
      const { renderer } = await (source.current ||= loadedFrom(opened.doc));
      for (const item of items) {
        if (!drawings.current.has(item)) drawings.current.set(item, drawingOfItem(renderer, item, opened.doc.fps || 30));
        const pose = drawings.current.get(item);
        if (!pose || pose.length < 2) continue;
        const shown = thumbs[item]?.frame ?? 0;
        let frame = shown, image = "";
        for (let tries = 0; tries < 8; tries += 1) {
          frame = (shown + 1 + Math.floor(Math.random() * (pose.length - 1))) % pose.length;
          image = poseFrameImage(pose, frame, "picked");
          if (image !== thumbs[item]?.image) break;
        }
        setThumbs((now) => ({ ...now, [item]: { image, frame } }));
        await new Promise((resolve) => setTimeout(resolve)); // each picture shows as it is made
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The thumbnails could not be drawn");
    } finally { setDrawing(false); }
  };
  const still = (item: string) => (opened?.doc.symbols.get(item)?.timeline.length ?? 1) < 2;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const result = await openFla(file, (fraction) => { if (!cancelled) setProgress(fraction); });
        if (cancelled) return;
        setOpened(result);
        setRows(result.poses.map((pose) => ({ item: pose.item, library: pose.name, generic: pose.generic, name: pose.name, edited: false, include: true })));
        // Each pose's first frame, drawn as the canvas and the library draw it; each picture shows as it is made.
        const missing: string[] = [];
        const loaded = await (source.current ||= loadedFrom(result.doc)).catch(() => { source.current = null; return null; });
        for (const { item } of result.poses) {
          if (cancelled) return;
          let image = "";
          try {
            if (loaded && !drawings.current.has(item)) drawings.current.set(item, drawingOfItem(loaded.renderer, item, result.doc.fps || 30));
            const pose = drawings.current.get(item);
            if (pose) image = poseFrameImage(pose, 0);
          } catch { /* drawn by the web player below */ }
          if (image) setPreviews((now) => ({ ...now, [item]: image })); else missing.push(item);
          await new Promise((resolve) => setTimeout(resolve));
        }
        if (cancelled) return;
        const rest = await posePreviews(result, missing).catch(() => ({ images: {}, skipped: [] }));
        if (!cancelled) { setPreviews((now) => ({ ...now, ...rest.images })); setSkipped(rest.skipped); setPreviewed(true); }
      } catch (cause) {
        if (!cancelled) onFallback(file, cause instanceof Error ? cause.message : "unreadable file");
      }
    })();
    return () => { cancelled = true; };
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps

  const nameOf = (row: Row, index: number) => (row.edited ? row.name
    : row.generic ? `${characterName.trim() || "Pose"} ${String(index + 1).padStart(2, "0")}` : row.library);
  const chosen = rows.filter((row) => row.include);
  // The master thumbnail: the starred pose while it is ticked, else the one the library would choose.
  const master = (chosen.find((row) => row.item === starred) || masterOf(chosen, (row) => nameOf(row, rows.indexOf(row))))?.item ?? null;
  const badName = (row: Row, index: number) => row.include && !poseClassName(nameOf(row, index));
  const canImport = Boolean(opened) && !busy && chosen.length > 0 && characterName.trim() !== "" && !rows.some(badName);
  const choices = () => rows.map((row, index) => ({ item: row.item, name: nameOf(row, index).trim(), include: row.include }));
  const importNow = async () => {
    if (!opened || !canImport) return;
    setBusy(true);
    setError("");
    try {
      const { zip } = await buildFlaPackage(opened, characterName, choices());
      const { renderer } = await (source.current ||= loadedFrom(opened.doc));
      await onImport(zip, {
        removed: removeUnused ? opened.unused : [],
        thumbs: chosen.flatMap((row) => (thumbs[row.item] ? [{ item: row.item, ...thumbs[row.item] }] : [])),
        master,
        itemOfClass: (name) => renderer.itemOfClass(name),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Import failed");
      setBusy(false);
    }
  };
  const importRef = useRef(importNow);
  importRef.current = importNow;
  const setRow = (item: string, patch: Partial<Row>) => setRows((list) => list.map((row) => (row.item === item ? { ...row, ...patch } : row)));

  return createPortal(
    <div className="cb-adjust-backdrop cb-fla-import-backdrop" onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); void importRef.current(); }
    }}>
      <div className="cb-fla-import" data-keep-place data-keep-in-view role="dialog" aria-modal="true" aria-label="Import .fla">
        <header><PanelClose onClose={() => { if (!busy) onClose(); }} label="Cancel" />Import .fla</header>
        {!opened ? (
          <div className="cb-fla-import-reading">
            <p>Reading <b>{file.name}</b>…</p>
            <div className="cb-fla-import-bar"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          </div>
        ) : (
          <div className="cb-fla-import-body">
            <label className="cb-fla-import-name">Character name
              <input value={characterName} onChange={(event) => setCharacterName(event.target.value)} maxLength={80} autoFocus />
            </label>
            <p className="cb-fla-import-info">
              {rows.length} pose{rows.length === 1 ? "" : "s"} found · {Math.round(opened.doc.width)}×{Math.round(opened.doc.height)} · {Math.round(opened.doc.fps)} fps
              {" · "}{chosen.length} selected
              <button type="button" onClick={() => setRows((list) => list.map((row) => ({ ...row, include: chosen.length !== list.length })))}>
                {chosen.length === rows.length ? "Select none" : "Select all"}
              </button>
            </p>
            <div className="cb-fla-import-tools">
              <button type="button" disabled={drawing || busy || !chosen.length} onClick={() => void autoThumbnail(chosen.map((row) => row.item))}
                title="A picture from another frame for every ticked pose; click again for others">{drawing ? "Drawing…" : "Auto thumbnail all"}</button>
              <span className="cb-fla-import-unused">
                {opened.unused.length ? <>
                  <b>{opened.unused.length}</b> unused symbol{opened.unused.length === 1 ? "" : "s"} found
                  <button type="button" onClick={() => setListUnused((now) => !now)}>{listUnused ? "Hide list" : "View list"}</button>
                  <label title="Left out of the character's Library; your .fla is not changed, and Put back in the Library lists them again">
                    <input type="checkbox" checked={removeUnused} onChange={(event) => setRemoveUnused(event.target.checked)} />Remove unused symbols
                  </label>
                </> : "No unused symbols"}
              </span>
            </div>
            {listUnused && <ul className="cb-fla-import-unused-list">{opened.unused.map((item) => <li key={item} title={readable(item)}>{readable(item)}</li>)}</ul>}
            <ul className="cb-fla-import-poses">
              {rows.map((row, index) => (
                <li key={row.item} className={row.include ? "" : "off"}>
                  <label className="cb-fla-import-pick" title={row.include ? "Untick to leave this pose out" : "Tick to import this pose"}>
                    <input type="checkbox" checked={row.include} onChange={(event) => setRow(row.item, { include: event.target.checked })} />
                    <span className="cb-fla-import-thumb">
                      {thumbs[row.item] || previews[row.item] ? <img src={thumbs[row.item]?.image ?? previews[row.item]} alt="" /> : <i>{previewed ? "No preview" : "Drawing…"}</i>}
                    </span>
                  </label>
                  {row.include && <button type="button" className={`cb-master-star${row.item === master ? " on" : ""}`} aria-pressed={row.item === master} disabled={busy} onClick={() => setStarred(row.item)}
                    aria-label={`Master thumbnail: ${nameOf(row, index)}`} title={row.item === master ? "Shown on the character's card in the library" : "Make this pose the character's master thumbnail"}>
                    <MasterStar />{row.item === master && "Master"}</button>}
                  <button type="button" className="cb-fla-import-auto" disabled={drawing || busy || still(row.item)} onClick={() => void autoThumbnail([row.item])}
                    title={still(row.item) ? "This pose has only one frame" : "A picture from another frame; click again for another"}>Auto thumbnail</button>
                  <input className={`cb-fla-import-pose-name ${badName(row, index) ? "bad" : ""}`} value={nameOf(row, index)} aria-label="Pose name" maxLength={60}
                    title={badName(row, index) ? "Use English letters or numbers in the name" : "Pose name in the library"}
                    onChange={(event) => setRow(row.item, { name: event.target.value, edited: true })} />
                  {nameOf(row, index) !== row.library && <small className="cb-fla-import-library" title="Its name in the .fla library">{row.library}</small>}
                </li>
              ))}
            </ul>
            {skipped.length > 0 && <p className="cb-fla-import-note">Not imported yet: {skipped.join(", ")}.</p>}
            {error && <p className="cb-fla-import-error" role="alert">{error}</p>}
            <div className="cb-fla-import-actions">
              <button type="button" className="cb-fs-cancel" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="button" className="cb-fs-create" disabled={!canImport} onClick={() => void importNow()}>
                {busy ? "Importing…" : `Import ${chosen.length} pose${chosen.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
