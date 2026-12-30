"use client";

import { useState } from "react";
import { soundName } from "@/lib/lipsync/mouth";
import type { EditorObject } from "@/types";

/** A character's mouth track along the foot of its timeline row: one block per mouth shape; drag it to retime it. */
export default function MouthTrack({ layer, cell, fps, end, onMove, onPick }: {
  layer: EditorObject; cell: number; fps: number;
  /** The frame after the layer's last one. */
  end: number;
  onMove: (fromMs: number, toMs: number) => void;
  onPick: (ms: number) => void;
}) {
  const keys = layer.lipSync?.keys || [];
  const start = Math.round(Math.max(0, Number(layer.startTime || 0)) * fps);
  const [drag, setDrag] = useState<{ ms: number; x: number; frames: number } | null>(null);
  return (
    <>
      {keys.map(([ms, viseme], index) => {
        const frame = Math.round((ms / 1000) * fps), name = soundName(viseme, layer.lipSync?.own);
        const next = index + 1 < keys.length ? Math.min(end, Math.round((keys[index + 1][0] / 1000) * fps)) : end;
        // Only where the character is: marks outside its frames stay saved (it may be made longer again), and are not shown.
        const from = Math.max(frame, start);
        if (next <= from) return null;
        const shift = drag?.ms === ms ? drag.frames : 0;
        return (
          <b key={ms} className={`cb-mouth-key ${viseme === "Neutral" ? "rest" : ""}`} title={`${name} · frame ${frame + 1} (drag to move)`}
            style={{ left: `${(from + shift) * cell}px`, width: `${(next - from) * cell}px` }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.stopPropagation(); event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ ms, x: event.clientX, frames: 0 });
            }}
            onPointerMove={(event) => { if (drag?.ms === ms) setDrag({ ...drag, frames: Math.max(Math.min(0, -frame), Math.round((event.clientX - drag.x) / cell)) }); }}
            onPointerUp={() => {
              if (drag?.ms !== ms) return;
              if (drag.frames) onMove(ms, ((frame + drag.frames) / fps) * 1000); else onPick(ms);
              setDrag(null);
            }}
            onPointerCancel={() => setDrag(null)}>
            {viseme === "Neutral" ? "" : name}
          </b>
        );
      })}
    </>
  );
}
