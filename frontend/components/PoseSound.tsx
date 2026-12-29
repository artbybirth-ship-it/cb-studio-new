"use client";

// The scene's sounds inside a character's pose: their rows on the pose's timeline, and the sound while its playhead plays
// or is moved. The pose counts its own frames, so every sound is shifted by the scene time the pose's frame 1 stands at.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { loadSound, onSoundLoaded, playPieces, soundLength } from "@/lib/audio/player";
import { soundPlan, syncOf, type SoundPiece } from "@/lib/audio/sound";
import { resolveSourceSeekMs } from "@/lib/partKeyframes";
import type { EditorObject } from "@/types";

/** Set by the editor while a character's pose is open: the scene's sounds, its length, the character and the scene's playhead. */
export type PoseSoundValue = { sounds: EditorObject[]; duration: number; character: EditorObject; playhead: number; open: (soundId: string) => void };
export const PoseSoundContext = createContext<PoseSoundValue | null>(null);

/** One sound's row: the stretches of its file that are heard, `at` in the pose's seconds. */
export type SoundRow = { id: string; name: string; parts: Array<{ url: string; at: number; offset: number; length: number }>; open: () => void };

export function usePoseSound({ show, playing, frame, frames, fps }: { show: boolean; playing: boolean; frame: number; frames: number; fps: number }): SoundRow[] {
  const value = useContext(PoseSoundContext);
  const [loaded, setLoaded] = useState(0);
  useEffect(() => onSoundLoaded(() => setLoaded((count) => count + 1)), []);
  const sounds = show && value?.sounds.length ? value.sounds : null;
  useEffect(() => { sounds?.forEach((sound) => void loadSound(sound.assetUrl!)); }, [sounds]);

  // The scene time of the pose's frame 1: the frame shown when it was opened, counted back from the scene's playhead.
  let shift = 0;
  if (value) {
    const time = Math.max(value.playhead, Number(value.character.startTime || 0));
    let seek = resolveSourceSeekMs(value.character, time) / 1000;
    if (value.character.loopMode === "loop" && frames > 0) seek %= frames / fps;
    shift = time - seek;
  }

  const plan = useMemo<SoundPiece[]>(() => (sounds ? soundPlan(sounds, value!.duration, soundLength) : []), [sounds, value?.duration, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo<SoundRow[]>(() => (sounds || []).filter((sound) => syncOf(sound) !== "stop").map((sound) => ({
    id: sound.id,
    name: sound.name,
    open: () => value!.open(sound.id),
    parts: plan.filter((piece) => piece.id === sound.id).flatMap((piece) => {
      // What lies before the pose's frame 1 is left off.
      const before = Math.max(0, shift - piece.at);
      return piece.length - before > 0.001 ? [{ url: piece.url, at: piece.at + before - shift, offset: piece.offset + before, length: piece.length - before }] : [];
    }),
  })), [sounds, plan, shift]);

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
    e.sources = playPieces(c, soundPlan(streams, value!.duration, soundLength), at, c.currentTime, 2 / fps);
  }, [frame, playing, plan, sounds, shift, fps, stop, context]); // eslint-disable-line react-hooks/exhaustive-deps

  return rows;
}
