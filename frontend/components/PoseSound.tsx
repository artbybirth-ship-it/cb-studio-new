"use client";

// The scene's sounds inside a character's pose: their rows on the pose's timeline, and the sound while its playhead plays
// or is moved. The pose counts its own frames, so every sound is shifted by the scene time the pose's frame 1 stands at.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { loadSound, onSoundLoaded, playPieces, soundLength } from "@/lib/audio/player";
import { soundPlan, soundPlanInside, syncOf, type SceneSound, type SoundPiece } from "@/lib/audio/sound";
import { resolveSourceSeekMs } from "@/lib/partKeyframes";
import type { MoodKey, MouthKey } from "@/lib/lipsync/mouth";
import type { EditorObject } from "@/types";

/** Set by the editor while a character's pose is open: the scene's sounds, its length, the character and the scene's playhead. */
export type PoseSoundValue = { /** With the character inside a symbol: the symbol's own sounds and the scene's (`outer`). */ sounds: SceneSound[]; duration: number; character: EditorObject; playhead: number; open: (soundId: string) => void;
  /** The character's lip sync, seen and changed inside its pose (the native pose editor); its times are the scene's. */
  lip?: {
    /** Its window. */
    open: () => void; move: (fromMs: number, toMs: number, kind?: "mood") => void;
    /** Where the pose's playhead stands, in scene seconds: told while the window is open. */
    onTime?: (seconds: number) => void;
    /** Moves the pose's playhead to a scene time; the open pose puts it here. */
    seek: { current: ((seconds: number) => void) | null };
  };
};
/** The scene time (seconds) of the pose's frame 1: the frame shown when it was opened, counted back from the scene's playhead. */
export function poseShift(value: PoseSoundValue | null, frames: number, fps: number): number {
  if (!value) return 0;
  const time = Math.max(value.playhead, Number(value.character.startTime || 0));
  let seek = resolveSourceSeekMs(value.character, time) / 1000;
  if (value.character.loopMode === "loop" && frames > 0) seek %= frames / fps;
  return time - seek;
}
export const PoseSoundContext = createContext<PoseSoundValue | null>(null);

/** One sound's row: the stretches of its file that are heard, `at` in the pose's seconds. */
export type SoundRow = { id: string; name: string; parts: Array<{ url: string; at: number; offset: number; length: number }>; open: () => void;
  /** The character's mouth shapes in place of a sound: a stand-in whose times count from the pose's frame 1. */
  mouth?: { layer: EditorObject; move: (fromMs: number, toMs: number, kind?: "mood") => void; pick: (ms: number) => void };
  /** The frames a second of the timeline the row is on. */
  fps: number;
};

const planOf = (sounds: SceneSound[], duration: number) => [...soundPlan(sounds.filter((o) => !o.outer), duration, soundLength), ...soundPlanInside(sounds.filter((o) => o.outer), soundLength)];

export function usePoseSound({ show, playing, frame, frames, fps }: { show: boolean; playing: boolean; frame: number; frames: number; fps: number }): SoundRow[] {
  const value = useContext(PoseSoundContext);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => onSoundLoaded(() => setLoaded((count) => count + 1)), []);
  const sounds = show && value?.sounds.length ? value.sounds : null;
  useEffect(() => { sounds?.forEach((sound) => void loadSound(sound.assetUrl!)); }, [sounds]);

  const shift = poseShift(value, frames, fps);

  const plan = useMemo<SoundPiece[]>(() => (sounds ? planOf(sounds, value!.duration) : []), [sounds, value?.duration, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo<SoundRow[]>(() => (sounds || []).filter((sound) => syncOf(sound) !== "stop").map((sound) => ({
    id: sound.id,
    name: sound.name,
    fps,
    open: () => value!.open(sound.id),
    parts: plan.filter((piece) => piece.id === sound.id).flatMap((piece) => {
      // What lies before the pose's frame 1 is left off.
      const before = Math.max(0, shift - piece.at);
      return piece.length - before > 0.001 ? [{ url: piece.url, at: piece.at + before - shift, offset: piece.offset + before, length: piece.length - before }] : [];
    }),
  })), [sounds, plan, shift, fps]);
  const lipSync = show && value?.lip ? value.character.lipSync : undefined, lip = useRef(value?.lip);
  lip.current = value?.lip;
  const mouth = useMemo<SoundRow[]>(() => (lipSync && (lipSync.keys.length || lipSync.moods) ? [{
    id: "mouth", name: "Mouth", fps, parts: [], open: () => lip.current?.open(),
    mouth: {
      layer: { ...value!.character, startTime: 0, lipSync: { ...lipSync, keys: lipSync.keys.map(([at, ...rest]): MouthKey => [at - shift * 1000, ...rest]),
        ...(lipSync.moods ? { moods: { ...lipSync.moods, keys: lipSync.moods.keys.map(([at, ...rest]): MoodKey => [at - shift * 1000, ...rest]) } } : {}) } },
      move: (from, to, kind) => lip.current?.move(from + shift * 1000, Math.max(0, to + shift * 1000), kind),
      pick: (ms) => { lip.current?.seek.current?.(ms / 1000 + shift); lip.current?.open(); },
    },
  }] : []), [lipSync, shift, fps]); // eslint-disable-line react-hooks/exhaustive-deps

  const engine = useRef<{ context: AudioContext | null; sources: AudioBufferSourceNode[]; from: number | null; since: number }>({ context: null, sources: [], from: null, since: 0 });
  const stop = useCallback(() => {
    const e = engine.current;
    e.sources.forEach((source) => { try { source.stop(); } catch { /* already over */ } });
    e.sources = [];
    e.from = null;
  }, []);
  const context = useCallback(() => {
    const e = engine.current;
    if (!e.context) e.context = new AudioContext();
    if (e.context.state === "suspended") void e.context.resume().catch(() => undefined);
    return e.context;
  }, []);
  useEffect(() => () => { stop(); void engine.current.context?.close(); engine.current.context = null; }, [stop]);
  useEffect(() => { stop(); }, [plan, stop]);

  const last = useRef({ frame, playing });
  useEffect(() => {
    const before = last.current;
    last.current = { frame, playing };
    const at = shift + frame / fps;
    const e = engine.current;
    if (playing) {
      if (!plan.length) return;
      // In step already (a loop back to frame 1 starts it again).
      if (e.from !== null && Math.abs(e.from + (performance.now() - e.since) / 1000 - at) < 0.25) return;
      stop();
      const c = context();
      e.sources = playPieces(c, plan, at, c.currentTime + 0.02);
      e.from = at;
      e.since = performance.now();
      return;
    }
    if (before.playing) { stop(); return; }
    if (before.frame === frame || !sounds) return;
    // Scrubbing: the Stream sounds under the playhead.
    stop();
    const streams = sounds.filter((sound) => ["stream", "stop"].includes(syncOf(sound)));
    if (!streams.length) return;
    const c = context();
    e.sources = playPieces(c, planOf(streams, value!.duration), at, c.currentTime, 2 / fps);
  }, [frame, playing, plan, sounds, shift, fps, stop, context]); // eslint-disable-line react-hooks/exhaustive-deps

  return useMemo(() => [...rows, ...mouth], [rows, mouth]);
}
