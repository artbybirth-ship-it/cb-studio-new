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
  const [drag, setDrag] = useState<{ ms: number; x: number; frames: number } | null>(null);
  return (
    <>
      {keys.map(([ms, viseme], index) => {
        const frame = Math.round((ms / 1000) * fps), name = soundName(viseme, layer.lipSync?.own);
        const next = index + 1 < keys.length ? Math.round((keys[index + 1][0] / 1000) * fps) : Math.max(end, frame + 1);
        const shift = drag?.ms === ms ? drag.frames : 0;
        return (
          <b key={ms} className={`cb-mouth-key ${viseme === "Neutral" ? "rest" : ""}`} title={`${name} · frame ${frame + 1} (drag to move)`}
            style={{ left: `${(frame + shift) * cell}px`, width: `${Math.max(1, next - frame) * cell}px` }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.stopPropagation(); event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ ms, x: event.clientX, frames: 0 });
            }}
            onPointerMove={(event) => { if (drag?.ms === ms) setDrag({ ...drag, frames: Math.max(-frame, Math.round((event.clientX - drag.x) / cell)) }); }}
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
