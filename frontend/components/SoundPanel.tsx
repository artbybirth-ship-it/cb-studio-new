"use client";

import { useEffect, useState } from "react";
import FloatingWindow from "./FloatingWindow";
import SoundEnvelopeDialog from "./SoundEnvelopeDialog";
import { loadSound, onSoundLoaded, soundLength } from "@/lib/audio/player";
import { envelopeOfEffect, SOUND_EFFECTS, SOUND_SYNCS, soundIn, syncOf, type SoundEffect, type SoundSync } from "@/lib/audio/sound";
import { SCRUB_END, SCRUB_START, scrubProps } from "@/lib/scrub";
import type { EditorObject } from "@/types";

type Props = {
  sound: EditorObject;
  fps: number;
  duration: number;
  playhead: number;
  onPatch: (patch: Partial<EditorObject>) => void;
  onSplit: () => void;
  onDelete: () => void;
  onClose: () => void;
};

const SYNC_HINTS: Record<SoundSync, string> = {
  stream: "Plays in step with the timeline and ends with its frames. Use it for dialogue.",
  event: "Starts on its frame and plays to its own end.",
  start: "Like Event, but stays quiet if this sound is already playing.",
  stop: "Silences this sound from its frame on.",
};

/** A number box: drag it sideways or type; Enter or leaving it applies what was typed. */
export function NumberBox({ label, unit, value, min, max, step, decimals, onChange }: { label: string; unit: string; value: number; min: number; max: number; step: number; decimals: number; onChange: (v: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const apply = () => {
    if (typed === null) return;
    const v = Number(typed);
    if (typed.trim() && Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v)));
    setTyped(null);
  };
  return (
    <label><span>{label}</span>
      <input inputMode="decimal" value={typed ?? value.toFixed(decimals)} onChange={(e) => setTyped(e.target.value)} onBlur={apply}
        onKeyDown={(e) => { if (e.key === "Enter") apply(); if (e.key === "Escape") setTyped(null); }}
        {...scrubProps({ value, onChange, min, max, step, decimals })} />
      <em>{unit}</em>
    </label>
  );
}

/** Animate's Sound settings, in a floating window (double-click a sound on the timeline). */
export default function SoundPanel({ sound, fps, duration, playhead, onPatch, onSplit, onDelete, onClose }: Props) {
  const [, setLoaded] = useState(0);
  const [editing, setEditing] = useState(false);
  const url = sound.assetUrl || "";
  useEffect(() => onSoundLoaded(() => setLoaded((count) => count + 1)), []);
  useEffect(() => { if (url) void loadSound(url); }, [url]);
  useEffect(() => { setEditing(false); }, [sound.id]);

  const file = soundLength(url);
  const sync = syncOf(sound);
  const start = Math.max(0, Number(sound.startTime || 0));
  const inS = soundIn(sound);
  const length = sound.actionDurationMs ? sound.actionDurationMs / 1000 : Math.max(0, duration - start);
  const repeat = Math.round(Number(sound.audioRepeat ?? 1));
  const effect: SoundEffect = sound.audioEffect || "none";
  const splittable = sync === "stream" && repeat === 1 && playhead > start + 0.001 && playhead < start + length - 0.001;

  return (
    <FloatingWindow title="Sound" name="sound" onClose={onClose}>
        <p className="cb-sound-name" title={sound.name}>♫ {sound.name}</p>
        <small>{file ? `${file.toFixed(2)} s file` : "Reading the sound…"}</small>

        <label><span>Volume</span>
          <input type="range" min={0} max={200} step={1} value={Math.round((sound.volume ?? 1) * 100)}
            onPointerDown={() => { window.dispatchEvent(new Event(SCRUB_START)); window.addEventListener("pointerup", () => window.dispatchEvent(new Event(SCRUB_END)), { once: true }); }}
            onChange={(e) => onPatch({ volume: Number(e.target.value) / 100 })} />
          <em>{Math.round((sound.volume ?? 1) * 100)}%</em>
        </label>

        <label><span>Sync</span>
          <select value={sync} onChange={(e) => onPatch({ audioSync: e.target.value as SoundSync })}>
            {SOUND_SYNCS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <small>{SYNC_HINTS[sync]}</small>

        {sync !== "stop" && <>
          <label><span>Effect</span>
            <select value={effect} onChange={(e) => {
              const next = e.target.value as SoundEffect;
              onPatch(next === "custom" ? { audioEffect: next, audioEnvelope: envelopeOfEffect(sound, file) } : { audioEffect: next });
              if (next === "custom") setEditing(true);
            }}>
              {SOUND_EFFECTS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          <label><span>Repeat</span>
            <select value={repeat <= 0 ? 0 : repeat} onChange={(e) => onPatch({ audioRepeat: Number(e.target.value), ...(Number(e.target.value) !== 1 && file ? { actionDurationMs: Math.max(1000 / fps, (duration - start) * 1000) } : {}) })}>
              {[...new Set([1, 2, 3, 4, 5, 10, Math.max(1, repeat)])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n === 1 ? "Once" : `${n} times`}</option>)}
              <option value={0}>Loop</option>
            </select>
          </label>
        </>}

        <NumberBox label="Start" unit="frame" value={Math.round(start * fps) + 1} min={1} max={100000} step={1} decimals={0}
          onChange={(v) => onPatch({ startTime: (Math.round(v) - 1) / fps })} />
        {sync !== "stop" && <NumberBox label="Time In" unit="s" value={inS} min={0} max={Math.max(0, file - 0.05)} step={0.01} decimals={2}
          onChange={(v) => onPatch({ audioInMs: Math.round(v * 1000), ...(file && repeat === 1 ? { actionDurationMs: Math.min(length, file - v) * 1000 } : {}) })} />}
        {sync === "stream" && <NumberBox label="Length" unit="s" value={length} min={1 / fps} max={file && repeat === 1 ? file - inS : 100000} step={0.01} decimals={2}
          onChange={(v) => onPatch({ actionDurationMs: v * 1000 })} />}

        {sync !== "stop" && <button type="button" onClick={() => setEditing(true)} disabled={!file}>Edit Envelope</button>}
        <button type="button" onClick={onSplit} disabled={!splittable} title={splittable ? "Cut the sound in two at the playhead" : "Put the playhead inside a Stream sound that plays once"}>Split Audio</button>
        <button type="button" className="danger" onClick={onDelete}>Delete Sound</button>
      {editing && <SoundEnvelopeDialog sound={sound} onApply={onPatch} onClose={() => setEditing(false)} />}
    </FloatingWindow>
  );
}
