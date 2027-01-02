"use client";

import { useEffect, useRef, useState } from "react";
import { Num } from "@/components/ControlBar";
import PanelClose from "@/components/PanelClose";
import type { Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { loadMemory, rememberCharacter } from "@/lib/memory";
import { fillCharacter, type FilledCharacter } from "@/lib/smart/character";
import type { CharacterSetup, Faces, PoseKind, PoseSetup } from "@/lib/smart/setup";

type Props = { character: Html5CharacterLibraryCharacter; onClose: () => void; onSaved: () => void };

/** A character's height and each pose's details, set once and used by Auto place. */
export default function CharacterSetupDialog({ character, onClose, onSaved }: Props) {
  const [filled, setFilled] = useState<FilledCharacter | null>(null);
  const [setup, setSetup] = useState<CharacterSetup | null>(null);
  const [failed, setFailed] = useState("");
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  useEffect(() => {
    let gone = false;
    void (async () => {
      const made = await fillCharacter(character, (await loadMemory()).smart?.characters[character.id]);
      if (!gone) { setFilled(made); setSetup(made.setup); }
    })();
    return () => { gone = true; };
  }, [character]);
  const change = (id: string, patch: Partial<PoseSetup>) => setSetup((now) => now && { ...now, poses: { ...now.poses, [id]: { ...now.poses[id], ...patch } } });
  const save = async () => {
    if (!setup) return;
    if (await rememberCharacter(character.id, setup)) { onSaved(); onClose(); } else setFailed("Could not save. Try again.");
  };
  return (
    <div className="cb-cp-modal cb-smart-over" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="cb-smart-dialog cb-smart-character" role="dialog" data-keep-in-view aria-modal="true" aria-label="Set up character"
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
        <header><PanelClose onClose={onClose} label="Cancel" />Set up character: {character.name}</header>
        {!setup || !filled ? <p className="cb-smart-note">Looking at the poses…</p> : <>
          <div className="cb-smart-row">
            <Num label="Height compared with an adult" word="Height" unit="%" min={10} max={300} decimals={0} value={setup.height} onChange={(height) => setSetup({ ...setup, height })} />
            <label className="cb-smart-check"><input type="checkbox" checked={setup.flip} onChange={(event) => setSetup({ ...setup, flip: event.target.checked })} />May be flipped to face others</label>
          </div>
          <div className="cb-smart-poses">
            {character.actions.map((action) => {
              const pose = setup.poses[action.id];
              return (
                <div key={action.id} className="cb-smart-pose">
                  <span className="cb-smart-thumb">{action.poseThumb?.url && <img src={action.poseThumb.url} alt="" draggable={false} />}</span>
                  <b title={action.actionName}>{action.actionName}</b>
                  {!filled.inks[action.id] ? <small>Cannot be measured: left out of Auto place</small> : <>
                    <select aria-label={`${action.actionName}: faces`} value={pose.faces} onChange={(event) => change(action.id, { faces: event.target.value as Faces })}>
                      <option value="left">Faces left</option><option value="front">Faces front</option><option value="right">Faces right</option>
                    </select>
                    <select aria-label={`${action.actionName}: kind`} value={pose.kind} onChange={(event) => change(action.id, { kind: event.target.value as PoseKind })}>
                      <option value="standing">Standing</option><option value="sitting">Sitting</option><option value="walking">Walking</option><option value="face">Face only</option>
                    </select>
                    <Num label={`${action.actionName}: size compared with standing`} word="Size" unit="%" min={10} max={200} decimals={0} value={pose.size} disabled={pose.kind === "face"} onChange={(size) => change(action.id, { size })} />
                  </>}
                </div>
              );
            })}
          </div>
        </>}
        <div className="cb-smart-foot">
          {failed && <span role="alert">{failed}</span>}
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="cb-smart-ok" disabled={!setup} onClick={() => void save()}>Save</button>
        </div>
      </div>
    </div>
  );
}
