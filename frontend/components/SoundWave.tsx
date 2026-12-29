"use client";

import { useEffect, useRef, useState } from "react";
import { loadSound, onSoundLoaded, PEAKS_PER_SECOND, soundFile } from "@/lib/audio/player";
import { soundIn } from "@/lib/audio/sound";
import type { EditorObject } from "@/types";

/** A sound's waveform inside its span on the timeline: `frames` cells of `cell` px from the sound's first frame. */
export default function SoundWave({ sound, frames, cell, fps }: { sound: EditorObject; frames: number; cell: number; fps: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [loaded, setLoaded] = useState(0);
  const url = sound.assetUrl || "";
  useEffect(() => onSoundLoaded(() => setLoaded((count) => count + 1)), []);
  useEffect(() => { if (url) void loadSound(url); }, [url]);
  const width = Math.min(16000, Math.max(1, Math.round(frames * cell)));
  const inS = soundIn(sound);
  const repeat = Math.round(Number(sound.audioRepeat ?? 1));
  useEffect(() => {
    const canvas = ref.current, context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const file = soundFile(url);
    if (!file) return;
    const one = Math.max(0.01, file.duration - inS);
    const secondsPerPx = frames / fps / width;
    const middle = canvas.height / 2;
    context.fillStyle = "#c9f2cf";
    for (let x = 0; x < width; x += 1) {
      let t = x * secondsPerPx;
      if (repeat > 0 && t >= one * repeat) break;
      t = inS + (t % one);
      let peak = 0;
      for (let i = Math.floor(t * PEAKS_PER_SECOND); i <= Math.floor((t + secondsPerPx) * PEAKS_PER_SECOND); i += 1) {
        for (const side of file.peaks) if ((side[i] || 0) > peak) peak = side[i];
      }
      const h = Math.max(1, peak * (canvas.height - 2));
      context.fillRect(x, middle - h / 2, 1, h);
    }
  }, [url, loaded, width, inS, repeat, frames, fps]);
  return <canvas ref={ref} className="cb-sound-wave" width={width} height={28} style={{ width }} aria-hidden="true" />;
}
