"use client";

import { useEffect, useRef, useState } from "react";
import { listenTo, type AutoStep } from "@/lib/lipsync/auto";
import { onRowOf, patchesFor, voicesFor, type Cast, type Stage } from "@/lib/lipsync/speakers";
import { hasDigits } from "@/lib/lipsync/speech";
import type { EditorObject } from "@/types";
import AutoLines from "./AutoLines";
import LipCast from "./LipCast";

const MB = 1e6;
export const stepText = ({ step, done, total }: AutoStep) => {
  if (step === "download") return `First time only: getting the speech model, ${Math.round(done / MB)} of ${Math.round(total / MB)} MB`;
  if (step === "load") return "Getting ready…";
  return total > 1 ? `Listening, part ${done + 1} of ${total}…` : "Listening…";
};

export const Hush = ({ on, disabled, onChange }: { on: boolean; disabled: boolean; onChange: (on: boolean) => void }) => (
  <label className="cb-lip-hush" title="Some poses move the mouth by themselves: who does not speak keeps it closed"><input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />Listeners keep their lips closed</label>
);

/** The top of the Lip Sync tab: a sound and what is said in it, to mouth shapes on the character's mouth track. */
export default function AutoLipSync({ sounds, playhead, fps, duration, canRun, onScript, usual, stage, onPatchMany, onApplied }: {
  sounds: EditorObject[]; playhead: number; fps: number; duration: number;
  /** Some mouth shapes are matched. */
  canRun: boolean;
  onScript: (soundId: string, script: string) => void;
  /** The window's character: speaks where the script names nobody. */
  usual: string;
  stage: Stage;
  onPatchMany: (patches: Record<string, Partial<EditorObject>>) => void;
  /** Auto Lip Sync was put on. */
  onApplied?: () => void;
}) {
  const [picked, setPicked] = useState(() => sounds.find((one) => playhead >= Number(one.startTime || 0) && playhead < Number(one.startTime || 0) + (one.actionDurationMs ? one.actionDurationMs / 1000 : Infinity))?.id || "");
  const sound = sounds.find((one) => one.id === picked) || sounds[0];
  const [script, setScript] = useState(sound?.audioScript || "");
  const [step, setStep] = useState<AutoStep | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const alive = useRef(true), latest = useRef({ stage, onPatchMany, onApplied });
  const [every, setEvery] = useState(false);
  /** Which character each name of the script is, and whether who only listens keeps the lips closed. */
  const [cast, setCast] = useState<Cast>({}), [hush, setHush] = useState(true);
  latest.current = { stage, onPatchMany, onApplied };
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setScript(sound?.audioScript || ""); setNote(null); }, [sound?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sound) return <small className="cb-lip-auto-none">For Auto Lip Sync, bring a sound onto the timeline first: File › Import › Import to Stage…</small>;
  const keepScript = () => { if (script.trim() !== (sound.audioScript || "")) onScript(sound.id, script.trim()); };
  const run = async () => {
    keepScript();
    setNote(null);
    setStep({ step: "load", done: 0, total: 0 });
    try {
      const listened = await listenTo({ sound, fps, duration, onStep: (now) => { if (alive.current) setStep(now); } }), who = onRowOf(stage, usual) || usual;
      const spoken = await voicesFor({ sound, listened, script, fps, stage: latest.current.stage, cast, usual: who });
      const muted = spoken.mute.length ? ` ${spoken.mute.join(" and ")} can't talk: the pose has no matched mouth.` : "";
      if (!spoken.voices.length) throw new Error(muted.trim() || "No line of this script is spoken by a character of this scene. Choose who is who above.");
      const patches = await patchesFor([{ spoken, was: spoken.shared ? onRowOf(stage, sound.audioSpeaker) : undefined }], latest.current.stage, fps, hush);
      if (!alive.current) return;
      const { frames, start } = spoken.voices[0].voice, { byScript } = spoken;
      if (spoken.shared) patches[sound.id] = { audioScript: script.trim(), audioSpeaker: spoken.voices[0].speaker };
      latest.current.onPatchMany(patches);
      latest.current.onApplied?.();
      const said = spoken.shared ? ` ${spoken.voices.map((one) => stage.characters.find((other) => other.id === one.speaker)?.name).join(" and ")} speak${spoken.voices.length > 1 ? "" : "s"} by the names in the script.${muted}` : "";
      setNote(script.trim() && !byScript ? { text: "Done, but the script does not match this sound, so I went by the sound alone. Paste only what is said in this sound.", bad: true }
        : { text: `Done: frames ${start + 1} to ${start + frames.length}.${said} ⌘Z takes it back.`, bad: Boolean(said && muted) });
    } catch (error) { if (alive.current) setNote({ text: error instanceof Error ? error.message : "Auto Lip Sync did not work.", bad: true }); }
    if (alive.current) setStep(null);
  };
  const part = step?.step === "download" && step.total ? step.done / step.total : null;
  return (
    <div className="cb-lip-auto">
      {sounds.length > 1 && <div className="cb-lip-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={!every} disabled={Boolean(step)} onClick={() => setEvery(false)}>One Sound</button>
        <button type="button" role="tab" aria-selected={every} disabled={Boolean(step)} onClick={() => { keepScript(); setEvery(true); }}>All Sounds</button>
      </div>}
      {every && sounds.length > 1 ? <AutoLines sounds={sounds} fps={fps} duration={duration} usual={usual} stage={stage} cast={cast} onCast={setCast} hush={hush} onHush={setHush} onPatchMany={onPatchMany} onApplied={onApplied} /> : <>
      {sounds.length > 1 && <label><span>Sound</span>
        <select value={sound.id} disabled={Boolean(step)} onChange={(e) => { keepScript(); setPicked(e.target.value); }}>
          {sounds.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      </label>}
      <textarea rows={stage.characters.length > 1 ? 4 : 3} value={script} disabled={Boolean(step)} aria-label="Script" placeholder={`What is said in ${sound.name}, in Hindi or English (Hindi in हिन्दी letters). Leave empty to go by the sound alone.${stage.characters.length > 1 ? "\nTwo people in one sound? Start each line with who speaks it:\nTitu: …" : ""}`}
        onChange={(e) => setScript(e.target.value)} onBlur={keepScript} />
      <LipCast script={script} stage={stage} cast={cast} usual={onRowOf(stage, usual)} disabled={Boolean(step)} onCast={setCast} />
      {stage.characters.length > 1 && <Hush on={hush} disabled={Boolean(step)} onChange={setHush} />}
      {hasDigits(script) && <small className="warn">Write numbers in words (25 → twenty five, पच्चीस).</small>}
      <button type="button" className="main" disabled={!canRun || Boolean(step)} onClick={() => void run()} title="Listens to the sound and places the mouth shapes; shapes already under this sound are replaced">
        {step ? stepText(step) : "Auto Lip Sync"}
        {step && <i className={part === null ? "busy" : ""} style={part === null ? undefined : { width: `${part * 100}%` }} />}
      </button>
      {!canRun && <small>Match the mouth shapes first, in Mouth Shapes.</small>}
      {note && <small className={note.bad ? "warn" : ""} role="status">{note.text}</small>}
      </>}
    </div>
  );
}
