"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { loadSound, onSoundLoaded, PEAKS_PER_SECOND, playPieces, soundFile, soundLength } from "@/lib/audio/player";
import { envelopeOfEffect, gainsAt, soundIn, soundPlan, type EnvelopePoint } from "@/lib/audio/sound";
import type { EditorObject } from "@/types";

const WIDTH = 720, LANE = 110, GAP = 14;
const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
type Drag = { kind: "point"; index: number; side: 0 | 1 } | { kind: "in" } | { kind: "out" };

/** Animate's Edit Envelope: the left and right channel, the volume points on them, and Time In / Time Out. */
export default function SoundEnvelopeDialog({ sound, onApply, onClose }: { sound: EditorObject; onApply: (patch: Partial<EditorObject>) => void; onClose: () => void }) {
  const url = sound.assetUrl || "";
  const [loaded, setLoaded] = useState(0);
  useEffect(() => onSoundLoaded(() => setLoaded((count) => count + 1)), []);
  useEffect(() => { void loadSound(url); }, [url]);
  const file = soundFile(url);
  const duration = file?.duration || 1;

  const [points, setPoints] = useState<EnvelopePoint[] | null>(null);
  const [range, setRange] = useState<[number, number] | null>(null);
  const [touched, setTouched] = useState({ points: false, range: false });
  useEffect(() => {
    if (!file || points) return;
    const inS = soundIn(sound);
    setRange([inS, Math.min(file.duration, sound.actionDurationMs ? inS + sound.actionDurationMs / 1000 : file.duration)]);
    setPoints(envelopeOfEffect(sound, file.duration));
  }, [file, loaded, points, sound]);

  const [inS, outS] = range || [0, duration];
  const x = (seconds: number) => (seconds / duration) * WIDTH;
  const top = (side: 0 | 1) => side * (LANE + GAP);
  const y = (side: 0 | 1, gain: number) => top(side) + 4 + (1 - Math.min(1, gain)) * (LANE - 8);

  const waves = useMemo(() => ([0, 1] as const).map((side) => {
    if (!file) return "";
    const peaks = file.peaks[side] || file.peaks[0];
    const middle = top(side) + LANE / 2;
    let path = "";
    for (let px = 0; px < WIDTH; px += 1) {
      let peak = 0;
      for (let i = Math.floor((px / WIDTH) * file.duration * PEAKS_PER_SECOND); i <= Math.floor(((px + 1) / WIDTH) * file.duration * PEAKS_PER_SECOND); i += 1) if ((peaks[i] || 0) > peak) peak = peaks[i];
      const h = Math.max(0.5, peak * (LANE - 10) / 2);
      path += `M${px + 0.5} ${(middle - h).toFixed(1)}V${(middle + h).toFixed(1)}`;
    }
    return path;
  }), [file]);

  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const at = (event: { clientX: number; clientY: number }) => {
    const rect = svg.current!.getBoundingClientRect();
    return { seconds: clamp((event.clientX - rect.left) / rect.width, 0, 1) * duration, py: ((event.clientY - rect.top) / rect.height) * (LANE * 2 + GAP) };
  };
  const gainAt = (side: 0 | 1, py: number) => Math.round(clamp(1 - (py - top(side) - 4) / (LANE - 8), 0, 1) * 100) / 100;

  const move = (event: React.PointerEvent) => {
    const held = drag.current;
    if (!held || !points || !range) return;
    const { seconds, py } = at(event);
    if (held.kind !== "point") {
      setRange(held.kind === "in" ? [Math.min(seconds, outS - 0.05), outS] : [inS, Math.max(seconds, inS + 0.05)]);
      setTouched((t) => ({ ...t, range: true }));
      return;
    }
    const low = held.index > 0 ? points[held.index - 1][0] : 0;
    const high = held.index < points.length - 1 ? points[held.index + 1][0] : duration * 1000;
    const next = points.map((p): EnvelopePoint => [...p]);
    next[held.index][0] = Math.round(clamp(seconds * 1000, low, high));
    next[held.index][held.side + 1] = gainAt(held.side, py);
    setPoints(next);
    setTouched((t) => ({ ...t, points: true }));
  };

  const addPoint = (event: React.PointerEvent, side: 0 | 1) => {
    if (!points) return;
    const { seconds, py } = at(event);
    const ms = Math.round(seconds * 1000);
    const [l, r] = gainsAt(points, ms);
    const point: EnvelopePoint = [ms, l, r];
    point[side + 1] = gainAt(side, py);
    const index = points.findIndex((p) => p[0] > ms);
    const next = [...points];
    next.splice(index < 0 ? next.length : index, 0, point);
    setPoints(next);
    setTouched((t) => ({ ...t, points: true }));
    drag.current = { kind: "point", index: index < 0 ? points.length : index, side };
    svg.current?.setPointerCapture(event.pointerId);
  };

  const hold = (event: React.PointerEvent, held: Drag) => {
    event.stopPropagation();
    drag.current = held;
    svg.current?.setPointerCapture(event.pointerId);
  };

  const player = useRef<{ context: AudioContext | null; sources: AudioBufferSourceNode[] }>({ context: null, sources: [] });
  const stop = () => { player.current.sources.forEach((s) => { try { s.stop(); } catch { /* over */ } }); player.current.sources = []; };
  const play = () => {
    stop();
    if (!points) return;
    const context = player.current.context || (player.current.context = new AudioContext());
    void context.resume();
    const heard: EditorObject = { ...sound, startTime: 0, audioInMs: inS * 1000, actionDurationMs: (outS - inS) * 1000, audioEffect: "custom", audioEnvelope: points, audioSync: "stream", audioRepeat: 1 };
    player.current.sources = playPieces(context, soundPlan([heard], outS - inS, soundLength), 0, context.currentTime + 0.02);
  };
  useEffect(() => () => { stop(); void player.current.context?.close(); player.current.context = null; }, []);

  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);

  const ok = () => {
    onApply({
      ...(touched.points ? { audioEffect: "custom" as const, audioEnvelope: points! } : {}),
      ...(touched.range ? { audioInMs: Math.round(inS * 1000), actionDurationMs: Math.round((outS - inS) * 1000) } : {}),
    });
    onClose();
  };
  const reset = () => { setPoints([]); setRange([0, duration]); setTouched({ points: true, range: true }); };

  return createPortal(
    <div ref={box} tabIndex={-1} className="cb-envelope" role="dialog" aria-label="Edit Envelope" data-drag-box
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => { if (!(event.metaKey || event.ctrlKey)) event.stopPropagation(); if (event.key === "Escape") onClose(); }}>
      <header data-drag-handle>Edit Envelope<span>{sound.name}</span></header>
      {!file || !points ? <p>Reading the sound…</p> : (
        <svg ref={svg} viewBox={`0 0 ${WIDTH} ${LANE * 2 + GAP}`} width={WIDTH} height={LANE * 2 + GAP}
          onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
          {([0, 1] as const).map((side) => (
            <g key={side}>
              <rect x={0} y={top(side)} width={WIDTH} height={LANE} className="lane" onPointerDown={(event) => addPoint(event, side)} />
              <path d={waves[side]} className="wave" />
              <text x={6} y={top(side) + 14}>{side ? "Right" : "Left"}</text>
              <polyline className="line" points={(points.length
                ? [[0, gainsAt(points, 0)[side]], ...points.map((p) => [x(p[0] / 1000), p[side + 1]]), [WIDTH, gainsAt(points, duration * 1000)[side]]]
                : [[0, 1], [WIDTH, 1]]).map(([px, gain]) => `${px},${y(side, gain)}`).join(" ")} />
              {points.map((point, index) => (
                <rect key={index} className="point" x={x(point[0] / 1000) - 4} y={y(side, point[side + 1]) - 4} width={8} height={8}
                  onPointerDown={(event) => hold(event, { kind: "point", index, side })}
                  onDoubleClick={() => { setPoints(points.filter((_, i) => i !== index)); setTouched((t) => ({ ...t, points: true })); }} />
              ))}
            </g>
          ))}
          <rect className="outside" x={0} y={0} width={x(inS)} height={LANE * 2 + GAP} />
          <rect className="outside" x={x(outS)} y={0} width={WIDTH - x(outS)} height={LANE * 2 + GAP} />
          {([["in", inS], ["out", outS]] as const).map(([kind, seconds]) => (
            <rect key={kind} className="edge" x={clamp(x(seconds) - 3, 0, WIDTH - 6)} y={0} width={6} height={LANE * 2 + GAP} onPointerDown={(event) => hold(event, { kind })}>
              <title>{kind === "in" ? "Time In" : "Time Out"}</title>
            </rect>
          ))}
        </svg>
      )}
      <p className="help">Time In {inS.toFixed(2)} s · Time Out {outS.toFixed(2)} s. Click a lane to add a point, drag it, double-click to remove it. Drag the side bars to trim.</p>
      <footer>
        <button type="button" onClick={play}>Play</button>
        <button type="button" onClick={stop}>Stop</button>
        <button type="button" onClick={reset}>Reset</button>
        <i />
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" onClick={ok}>OK</button>
      </footer>
    </div>,
    document.body,
  );
}
