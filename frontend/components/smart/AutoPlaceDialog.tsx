"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import PanelClose from "@/components/PanelClose";
import type { Html5CharacterLibraryAction, Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { loadMemory, onMemory, type Memory } from "@/lib/memory";
import { fillCharacter, type FilledCharacter } from "@/lib/smart/character";
import { defaultPose, usualSpots, type BackgroundSetup, type PlaceCharacter } from "@/lib/smart/setup";
import { useMediaLibrary } from "@/lib/useMediaLibrary";
import type { SetupPicture } from "./SceneSetupDialog";

export const MAX_PLACED = 4;
export type PlaceRequest = {
  picture: SetupPicture; setup: BackgroundSetup; replace: boolean;
  characters: (Omit<PlaceCharacter, "ink" | "sourceWidth" | "sourceHeight"> & { ink: PlaceCharacter["ink"]; character: Html5CharacterLibraryCharacter; action: Html5CharacterLibraryAction })[];
};
type Props = {
  characters: Html5CharacterLibraryCharacter[];
  /** The scene's own backgrounds: offered first, before the Backgrounds library's and those set up before. */
  scenePictures: SetupPicture[];
  /** Characters Auto place put in this scene before. */
  placedBefore: number;
  onSetUpScene: (picture: SetupPicture) => void;
  onSetUpCharacter: (character: Html5CharacterLibraryCharacter) => void;
  onPlace: (request: PlaceRequest) => void;
  onClose: () => void;
};

export default function AutoPlaceDialog({ characters, scenePictures, placedBefore, onSetUpScene, onSetUpCharacter, onPlace, onClose }: Props) {
  const [memory, setMemory] = useState<Memory | null>(null);
  const [url, setUrl] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [filled, setFilled] = useState<Record<string, FilledCharacter>>({});
  const [poses, setPoses] = useState<Record<string, string>>({});
  const [spots, setSpots] = useState<Record<string, string>>({});
  const [replace, setReplace] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  useEffect(() => { void loadMemory().then(setMemory); return onMemory(setMemory); }, []);

  const library = useMediaLibrary("backgrounds").items;
  const pictures = [...scenePictures, ...library.map((item) => ({ url: item.url, name: item.name })), ...Object.entries(memory?.smart?.backgrounds || {}).map(([url, saved]) => ({ url, name: saved.name }))]
    .filter((one, i, all) => all.findIndex((other) => other.url === one.url) === i);
  const picture = pictures.find((one) => one.url === url) || pictures.find((one) => memory?.smart?.backgrounds[one.url]) || pictures[0];
  const setup = picture ? memory?.smart?.backgrounds[picture.url] : undefined;
  const picked = useMemo(() => chosen.map((id) => characters.find((one) => one.id === id)).filter((one): one is Html5CharacterLibraryCharacter => Boolean(one)), [chosen, characters]);

  // The poses of the ticked characters, measured (again after their setup is saved).
  useEffect(() => {
    if (!memory) return;
    let gone = false;
    void (async () => {
      for (const character of picked) {
        const made = await fillCharacter(character, memory.smart?.characters[character.id]);
        if (gone) return;
        setFilled((now) => ({ ...now, [character.id]: made }));
      }
    })();
    return () => { gone = true; };
  }, [picked, memory]);

  const usual = setup?.spots.length ? usualSpots(setup.spots, picked.length) : [];
  const rows = picked.map((character, i) => {
    const made = filled[character.id];
    const usable = made ? character.actions.filter((action) => made.inks[action.id] && made.setup.poses[action.id].kind !== "face") : [];
    const poseId = usable.some((action) => action.id === poses[character.id]) ? poses[character.id] : made ? defaultPose(usable.map((a) => ({ id: a.id, name: a.actionName })), made.setup.poses) : "";
    const spot = setup?.spots.find((one) => one.id === spots[character.id]) || usual[i];
    return { character, made, usable, action: usable.find((action) => action.id === poseId), spot };
  });
  const ready = Boolean(setup && picture && rows.length && rows.every((row) => row.made && row.action && row.spot));
  const place = () => {
    if (!ready || !setup || !picture) return;
    onPlace({
      picture, setup, replace: replace && placedBefore > 0,
      characters: rows.map(({ character, made, action, spot }) => ({
        character, action: action!, spot: spot!, height: made!.setup.height, flip: made!.setup.flip, pose: made!.setup.poses[action!.id], ink: made!.inks[action!.id]!,
      })),
    });
  };

  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="cb-smart-dialog cb-smart-place" role="dialog" data-keep-in-view aria-modal="true" aria-label="Auto place"
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
        <header><PanelClose onClose={onClose} label="Cancel" />Auto place</header>
        {!pictures.length ? <p className="cb-smart-note">There is no background yet. Upload one on the Backgrounds tab, then open Auto place again.</p> : <>
          <div className="cb-smart-row">
            <label className="cb-smart-field">Background
              <select value={picture?.url || ""} onChange={(event) => setUrl(event.target.value)}>
                {pictures.map((one) => <option key={one.url} value={one.url}>{memory?.smart?.backgrounds[one.url]?.name || one.name}</option>)}
              </select>
            </label>
            <button type="button" disabled={!picture} onClick={() => picture && onSetUpScene(picture)}>Set up scene</button>
          </div>
          {memory && !setup && <p className="cb-smart-note">Set up this background first: mark its floor and standing spots.</p>}
          <div className="cb-smart-cast">
            {!characters.length && <p className="cb-smart-note">There are no characters in your library yet.</p>}
            {characters.map((character) => {
              const row = rows.find((one) => one.character.id === character.id);
              return (
                <div key={character.id} className="cb-smart-member" data-character={character.id}>
                  <label className="cb-smart-check"><input type="checkbox" checked={Boolean(row)} disabled={!row && chosen.length >= MAX_PLACED}
                    onChange={(event) => setChosen((now) => (event.target.checked ? [...now, character.id] : now.filter((id) => id !== character.id)))} />{character.name}</label>
                  {row && (!row.made ? <small>Looking at the poses…</small> : <>
                    <select aria-label={`${character.name}: pose`} value={row.action?.id || ""} onChange={(event) => setPoses((now) => ({ ...now, [character.id]: event.target.value }))}>
                      {row.usable.map((action) => <option key={action.id} value={action.id}>{action.actionName}</option>)}
                    </select>
                    <select aria-label={`${character.name}: spot`} value={row.spot?.id || ""} disabled={!setup?.spots.length} onChange={(event) => setSpots((now) => ({ ...now, [character.id]: event.target.value }))}>
                      {setup?.spots.map((spot) => <option key={spot.id} value={spot.id}>{spot.name}</option>)}
                    </select>
                  </>)}
                  <button type="button" onClick={() => onSetUpCharacter(character)}>Set up character</button>
                </div>
              );
            })}
          </div>
          {placedBefore > 0 && <label className="cb-smart-check cb-smart-row"><input type="checkbox" checked={replace} onChange={(event) => setReplace(event.target.checked)} />Replace the {placedBefore} placed by Auto place before</label>}
        </>}
        <div className="cb-smart-foot">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="cb-smart-ok" disabled={!ready} onClick={place}>Place</button>
        </div>
      </div>
    </div>
  );
}
