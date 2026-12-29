"use client";

import { useEffect, useRef, useState } from "react";
import { autoLipSync, type AutoResult, type AutoStep } from "@/lib/lipsync/auto";
import type { OwnSound } from "@/lib/lipsync/mouth";
import { hasDigits } from "@/lib/lipsync/speech";
import type { EditorObject } from "@/types";
import AutoLines from "./AutoLines";

const MB = 1e6;
export const stepText = ({ step, done, total }: AutoStep) => {
  if (step === "download") return `First time only: getting the speech model, ${Math.round(done / MB)} of ${Math.round(total / MB)} MB`;
  if (step === "load") return "Getting ready…";
  return total > 1 ? `Listening, part ${done + 1} of ${total}…` : "Listening…";
};

/** The top of the Lip Sync tab: a sound and what is said in it, to mouth shapes on the character's mouth track. */
export default function AutoLipSync({ sounds, playhead, fps, duration, own, canRun, onScript, onVoice, all }: {
  sounds: EditorObject[]; playhead: number; fps: number; duration: number; own: OwnSound[];
  /** Some mouth shapes are matched. */
  canRun: boolean;
  onScript: (soundId: string, script: string) => void;
  onVoice: (voice: AutoResult) => void;
  /** What Auto Lip Sync of all the sounds needs besides. */
  all: Omit<React.ComponentProps<typeof AutoLines>, "sounds" | "fps" | "duration">;
}) {
  const [picked, setPicked] = useState(() => sounds.find((one) => playhead >= Number(one.startTime || 0) && playhead < Number(one.startTime || 0) + (one.actionDurationMs ? one.actionDurationMs / 1000 : Infinity))?.id || "");
  const sound = sounds.find((one) => one.id === picked) || sounds[0];
  const [script, setScript] = useState(sound?.audioScript || "");
  const [step, setStep] = useState<AutoStep | null>(null);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const alive = useRef(true), done = useRef(onVoice);
  const [every, setEvery] = useState(false);
  done.current = onVoice;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setScript(sound?.audioScript || ""); setNote(null); }, [sound?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sound) return <small className="cb-lip-auto-none">For Auto Lip Sync, bring a sound onto the timeline first: File › Import › Import to Stage…</small>;
  const keepScript = () => { if (script.trim() !== (sound.audioScript || "")) onScript(sound.id, script.trim()); };
  const run = async () => {
    keepScript();
    setNote(null);
    setStep({ step: "load", done: 0, total: 0 });
    try {
      const voice = await autoLipSync({ sound, script, fps, duration, own, onStep: (now) => { if (alive.current) setStep(now); } });
      if (!alive.current) return;
      const { frames, start, byScript } = voice;
      done.current(voice);
      setNote(script.trim() && !byScript ? { text: "Done, but the script does not match this sound, so I went by the sound alone. Paste only what is said in this sound.", bad: true }
        : { text: `Done: frames ${start + 1} to ${start + frames.length}. ⌘Z takes it back.` });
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
      {every && sounds.length > 1 ? <AutoLines sounds={sounds} fps={fps} duration={duration} {...all} /> : <>
      {sounds.length > 1 && <label><span>Sound</span>
        <select value={sound.id} disabled={Boolean(step)} onChange={(e) => { keepScript(); setPicked(e.target.value); }}>
          {sounds.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
        </select>
      </label>}
      <textarea rows={3} value={script} disabled={Boolean(step)} aria-label="Script" placeholder={`What is said in ${sound.name}, in Hindi or English (Hindi in हिन्दी letters). Leave empty to go by the sound alone.`}
        onChange={(e) => setScript(e.target.value)} onBlur={keepScript} />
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
