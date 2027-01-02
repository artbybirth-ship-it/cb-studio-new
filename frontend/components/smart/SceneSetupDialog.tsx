"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import PanelClose from "@/components/PanelClose";
import { loadMemory, rememberBackground } from "@/lib/memory";
import { MAX_SPOTS, newBackgroundSetup, type BackgroundSetup, type Guide } from "@/lib/smart/setup";

export type SetupPicture = { url: string; name: string };
type Props = { picture: SetupPicture; stage: { width: number; height: number }; onClose: () => void; onSaved: () => void };

const within = (value: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, value));

/** A grey adult, drawn to the height given to it. */
const Adult = () => (
  <svg viewBox="0 0 36 100" preserveAspectRatio="none" aria-hidden="true">
    <circle cx="18" cy="9" r="8.5" />
    <path d="M9 19h18c4 0 6 3 6 7v26h-5V30h-1v68h-7V58h-4v40H9V30H8v22H3V26c0-4 2-7 6-7Z" />
  </svg>
);

/** A background's floor, set once: two grey adults (how tall a person looks at the back and at the front) and the standing spots. */
export default function SceneSetupDialog({ picture, stage, onClose, onSaved }: Props) {
  const [setup, setSetup] = useState<BackgroundSetup | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [failed, setFailed] = useState("");
  const area = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  useEffect(() => {
    let gone = false;
    void loadMemory().then((memory) => {
      if (!gone) setSetup(memory.smart?.backgrounds[picture.url] || newBackgroundSetup(picture.name.replace(/\.[^.]+$/, "")));
    });
    return () => { gone = true; };
  }, [picture]);

  /** Follows the pointer from here: `move` gets how far it has gone, in fractions of the picture. */
  const drag = (event: ReactPointerEvent<Element>, move: (dx: number, dy: number) => void) => {
    const box = area.current?.getBoundingClientRect();
    if (!box || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const x0 = event.clientX, y0 = event.clientY, target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    const on = (e: Event) => { const p = e as PointerEvent; move((p.clientX - x0) / box.width, (p.clientY - y0) / box.height); };
    const off = () => { target.removeEventListener("pointermove", on); target.removeEventListener("pointerup", off); target.removeEventListener("pointercancel", off); };
    target.addEventListener("pointermove", on);
    target.addEventListener("pointerup", off);
    target.addEventListener("pointercancel", off);
  };
  const guide = (which: "back" | "front", label: string) => {
    const g = setup![which];
    const set = (patch: Partial<Guide>) => setSetup((now) => now && { ...now, [which]: { ...now[which], ...patch } });
    return (
      <div className="cb-smart-adult" data-guide={which} style={{ left: `${g.x * 100}%`, top: `${(g.y - g.h) * 100}%`, height: `${g.h * 100}%` }}
        onPointerDown={(event) => drag(event, (dx, dy) => set({ x: within(g.x + dx), y: within(g.y + dy) }))}>
        <Adult />
        <i title="Drag to make the adult taller or shorter" onPointerDown={(event) => drag(event, (_, dy) => set({ h: within(g.h - dy, 0.05, 1.5) }))} />
        <em>{label}</em>
      </div>
    );
  };
  const addSpot = () => setSetup((now) => now && now.spots.length < MAX_SPOTS
    ? { ...now, spots: [...now.spots, { id: `spot-${Date.now()}`, name: `Spot ${now.spots.length + 1}`, x: 0.5, y: 0.9 }] } : now);
  const save = async () => {
    if (!setup) return;
    if (await rememberBackground(picture.url, setup)) { onSaved(); onClose(); } else setFailed("Could not save. Try again.");
  };
  // The part of the picture the stage shows when the picture covers it.
  const cover = natural ? Math.max(stage.width / natural.w, stage.height / natural.h) : 0;
  const seen = natural && cover ? { w: stage.width / (natural.w * cover), h: stage.height / (natural.h * cover) } : null;

  return (
    <div className="cb-cp-modal cb-smart-over" onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={root} tabIndex={-1} className="cb-smart-dialog cb-smart-scene" role="dialog" data-keep-in-view aria-modal="true" aria-label="Set up scene"
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); onClose(); } }}>
        <header><PanelClose onClose={onClose} label="Cancel" />Set up scene</header>
        {!setup ? <p className="cb-smart-note">Loading…</p> : <>
          <div className="cb-smart-row">
            <label className="cb-smart-field">Name<input value={setup.name} maxLength={80} onChange={(event) => setSetup({ ...setup, name: event.target.value })} /></label>
            <button type="button" onClick={addSpot}>Add spot</button>
          </div>
          <p className="cb-smart-note">Drag each grey adult to the floor and set its height with the dot above it. Drag the spots to where people can stand.</p>
          <div className="cb-smart-picture">
            <div ref={area} className="cb-smart-area">
              <img src={picture.url} alt="" draggable={false} onLoad={(event) => setNatural({ w: event.currentTarget.naturalWidth || stage.width, h: event.currentTarget.naturalHeight || stage.height })} />
              {seen && (seen.w < 0.995 || seen.h < 0.995) && <span className="cb-smart-seen" style={{ width: `${seen.w * 100}%`, height: `${seen.h * 100}%` }} />}
              {guide("back", "Back")}
              {guide("front", "Front")}
              {setup.spots.map((spot) => (
                <span key={spot.id} className="cb-smart-spot" data-spot={spot.id} style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
                  onPointerDown={(event) => drag(event, (dx, dy) => setSetup((now) => now && { ...now, spots: now.spots.map((other) => (other.id === spot.id ? { ...other, x: within(spot.x + dx), y: within(spot.y + dy) } : other)) }))}>
                  <em>{spot.name}</em>
                </span>
              ))}
            </div>
          </div>
          <div className="cb-smart-spots">
            {setup.spots.map((spot) => (
              <span key={spot.id}>
                <input aria-label="Spot name" value={spot.name} maxLength={40} onChange={(event) => setSetup({ ...setup, spots: setup.spots.map((other) => (other.id === spot.id ? { ...other, name: event.target.value } : other)) })} />
                <button type="button" aria-label={`Delete ${spot.name}`} title="Delete this spot" onClick={() => setSetup({ ...setup, spots: setup.spots.filter((other) => other.id !== spot.id) })}>×</button>
              </span>
            ))}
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
