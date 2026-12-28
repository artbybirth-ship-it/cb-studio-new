"use client";

/**
 * Master thumbnail (My characters › the picture icon on a character's card, or right-click › Change thumbnail…): the picture on the
 * character's own card. One of its poses (the card then follows that pose's picture), a picture from the computer, or Automatic.
 * Only the card changes: the poses and their pictures stay as they are.
 */
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { useEscClose } from "@/lib/escClose";
import type { Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { automaticMaster } from "@/lib/masterThumb";
import { PICTURE_TYPES, pictureAsThumb } from "@/lib/pictureFile";
import CharacterThumb from "./CharacterThumb";
import PanelClose from "./PanelClose";

type Choice = { kind: "auto" } | { kind: "pose"; id: string } | { kind: "picture" };

export default function MasterThumbnailDialog({ character, onSaved, onClose }: { character: Html5CharacterLibraryCharacter; onSaved: () => Promise<void>; onClose: () => void }) {
  const saved = character.masterThumb;
  const [choice, setChoice] = useState<Choice>(() => (saved?.url ? { kind: "picture" }
    : saved?.actionId && character.actions.some((action) => action.id === saved.actionId) ? { kind: "pose", id: saved.actionId } : { kind: "auto" }));
  // The user's own picture: one just added, else the saved one.
  const [added, setAdded] = useState<string | null>(null);
  const picture = added || saved?.url || null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEscClose(!busy, onClose);

  const shownPose = choice.kind === "pose" ? choice.id : choice.kind === "auto" ? automaticMaster(character)?.id : undefined;
  const addPicture = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try { setAdded(await pictureAsThumb(file)); setChoice({ kind: "picture" }); }
    catch { setError("That file could not be read as a picture."); }
  };
  const save = async () => {
    if (busy || !character.libraryPackageId) return;
    const same = choice.kind === "picture" ? !added : choice.kind === "pose" ? saved?.actionId === choice.id : !saved;
    if (same) { onClose(); return; }
    setBusy(true); setError("");
    try {
      await api.setMasterThumb(character.libraryPackageId, character.id, choice.kind === "picture" ? { image: added! } : choice.kind === "pose" ? { actionId: choice.id } : null);
      await onSaved();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The thumbnail could not be saved");
      setBusy(false);
    }
  };

  const tile = (key: string, name: string, on: boolean, choose: () => void, thumb: React.ReactNode) => (
    <button key={key} type="button" role="radio" aria-checked={on} className="cb-master-tile" disabled={busy} onClick={choose} title={name}>
      <span className="cb-master-tile-name">{name}</span>
      <span className="cb-master-tile-thumb">{thumb}{on && <b className="cb-master-label"><MasterStar />Master</b>}</span>
    </button>
  );
  return createPortal(
    <div className="cb-adjust-backdrop cb-fla-import-backdrop" onKeyDown={(event) => event.stopPropagation()}>
      <div className="cb-fla-import cb-master" data-keep-place data-keep-in-view role="dialog" aria-modal="true" aria-label="Master thumbnail">
        <header><PanelClose onClose={() => { if (!busy) onClose(); }} label="Cancel" />Master thumbnail</header>
        <div className="cb-fla-import-body">
          <p className="cb-fla-import-info">Click the pose to show on the card of <b>{character.name}</b>. The poses themselves do not change.</p>
          <div className="cb-fla-import-tools">
            <button type="button" disabled={busy} onClick={() => input.current?.click()} title="Choose a picture on this computer">Add thumbnail</button>
            <button type="button" disabled={busy} aria-pressed={choice.kind === "auto"} onClick={() => setChoice({ kind: "auto" })} title="Let the app choose: Front, then an idle or standing pose, then the first pose">Automatic</button>
          </div>
          <input ref={input} type="file" accept={PICTURE_TYPES} hidden onChange={(event) => { void addPicture(event.target.files?.[0]); event.target.value = ""; }} />
          <div className="cb-master-tiles" role="radiogroup" aria-label="Pose to show">
            {picture && tile("picture", "Your picture", choice.kind === "picture", () => setChoice({ kind: "picture" }), <img src={picture} alt="" className="cb-thumb-fit-image" draggable={false} />)}
            {character.actions.map((action) => tile(action.id, action.actionName, action.id === shownPose, () => setChoice({ kind: "pose", id: action.id }),
              <CharacterThumb thumbUrl={action.thumbUrl} label={action.actionName} />))}
          </div>
          {error && <p className="cb-fla-import-error" role="alert">{error}</p>}
          <div className="cb-fla-import-actions">
            <button type="button" className="cb-fs-cancel" disabled={busy} onClick={onClose}>Cancel</button>
            <button type="button" className="cb-fs-create" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export const MasterStar = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.9l1.9 3.9 4.2.6-3 3 .7 4.2L8 11.6l-3.8 2 .7-4.2-3-3 4.2-.6z" /></svg>;
