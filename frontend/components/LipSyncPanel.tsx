"use client";

import AutoLipSync from "./AutoLipSync";
import FloatingWindow from "./FloatingWindow";
import { NumberBox } from "./SoundPanel";
import { useEffect, useMemo, useRef, useState } from "react";
import { createNativeCharacter, type MouthSymbol, type NativeCharacter } from "@/lib/native/character";
import { resolvePoseSource } from "@/lib/native/resolve";
import { FEEL, frameFor, isBuiltIn, keyAt, nearestTo, removeKey, setKey, soundName, VISEME_HINTS, VISEMES, visemeAt, withoutSound, type LipSync, type MouthChart, type OwnSound, type Feel, type Viseme } from "@/lib/lipsync/mouth";
import { loadMemory, rememberMouth } from "@/lib/memory";
import type { AutoResult } from "@/lib/lipsync/auto";
import { lipSyncOf } from "@/lib/lipsync/known";
import { putVoice } from "@/lib/lipsync/voice";
import type { EditorObject } from "@/types";

type Props = {
  character: EditorObject;
  fps: number;
  playhead: number;
  duration: number;
  /** The scene's sounds, for Auto Lip Sync. */
  sounds: EditorObject[];
  onScript: (soundId: string, script: string) => void;
  /** The characters that can speak (one for each timeline row), and the placed poses on a character's row. */
  characters: EditorObject[];
  rowOf: (id: string) => EditorObject[];
  onPatch: (patch: Partial<EditorObject>) => void;
  /** Several objects changed as one step. */
  onPatchMany: (patches: Record<string, Partial<EditorObject>>) => void;
  onSeek: (seconds: number) => void;
  onClose: () => void;
};
const short = (item: string) => item.split("/").pop() || item;

/** A character's lip sync, in a floating window: its mouth drawings matched to the sounds once, then a mouth shape at the playhead. */
export default function LipSyncPanel({ character, fps, playhead, duration, sounds: audio, characters, rowOf, onScript, onPatch, onPatchMany, onSeek, onClose }: Props) {
  const handle = useRef<NativeCharacter | null>(null);
  const [state, setState] = useState<"reading" | "ready" | "none" | "failed">("reading");
  const [symbols, setSymbols] = useState<MouthSymbol[]>([]);
  const [item, setItem] = useState("");
  const [pictures, setPictures] = useState<string[]>([]);
  const [fileKey, setFileKey] = useState("");
  const [remembered, setRemembered] = useState<Record<string, MouthChart>>({});
  const [rememberedOwn, setRememberedOwn] = useState<OwnSound[]>([]);
  /** The Add Sound / Edit Sound boxes; `id` empty: a new sound. */
  const [form, setForm] = useState<OwnSound | null>(null);
  const [tab, setTab] = useState<"setup" | "sync">("setup");
  const [sound, setSound] = useState<Viseme>("Neutral");

  const lip: LipSync = character.lipSync || { charts: {}, keys: [] };
  const charts = useMemo(() => {
    const all: Record<string, MouthChart> = { ...remembered };
    for (const [symbol, one] of Object.entries(lip.charts)) all[symbol] = { ...remembered[symbol], ...one };
    return all;
  }, [remembered, lip.charts]);
  const own = useMemo(() => [...rememberedOwn, ...(lip.own || []).filter((one) => !rememberedOwn.some((kept) => kept.id === one.id))], [rememberedOwn, lip.own]);
  const sounds: Viseme[] = [...VISEMES, ...own.map((one) => one.id)];
  const ownNow = own.find((one) => one.id === sound);
  const hint = (v: Viseme) => {
    if (isBuiltIn(v)) return VISEME_HINTS[v];
    return own.find((one) => one.id === v)?.letters || "placed by hand only (no letters)";
  };
  const chart: MouthChart = charts[item] || {};
  const matched = sounds.filter((v) => chart[v] != null).length;

  // The character's own drawing, to find its mouth symbols and picture them.
  useEffect(() => {
    let alive = true;
    setState("reading");
    (async () => {
      const made = createNativeCharacter(character);
      const [ok, source, memory] = await Promise.all([made.load().catch(() => false), resolvePoseSource(character.assetUrl!).catch(() => null), loadMemory()]);
      if (!alive) return;
      if (!ok || !source) { setState("failed"); return; }
      handle.current = made;
      const found = made.mouthSymbols();
      const key = source.flaUrl.split("?")[0];
      const kept = (memory.mouths?.[key] || {}) as Record<string, MouthChart>;
      setFileKey(key);
      setRemembered(kept);
      setRememberedOwn(memory.mouthSounds?.[key] || []);
      setSymbols(found);
      const first = found.find((s) => character.lipSync?.charts[s.item]) || found.find((s) => kept[s.item]) || found[0];
      setItem(first?.item || "");
      setState(first ? "ready" : "none");
      if (first && Object.keys(character.lipSync?.charts[first.item] || kept[first.item] || {}).length > 2) setTab("sync");
    })();
    return () => { alive = false; };
  }, [character.id, character.assetUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setPictures(item && handle.current ? handle.current.mouthPictures(item) : []); }, [item, state]);

  const save = (next: Partial<LipSync>) => onPatch({ lipSync: { ...lip, charts, own, ...next } });
  /** Auto Lip Sync's result on this character, and on the other poses of its row (a sound can run over several). */
  const putAuto = async (voice: AutoResult) => {
    const patches: Record<string, Partial<EditorObject>> = {};
    for (const pose of rowOf(character.id)) patches[pose.id] = { lipSync: putVoice(pose.id === character.id ? { ...lip, charts, own } : await lipSyncOf(pose), voice, fps) };
    onPatchMany(patches);
  };
  const feel = { ...FEEL, ...lip.feel };
  const setFeel = (patch: Partial<Feel>) => {
    const patches: Record<string, Partial<EditorObject>> = {};
    for (const pose of rowOf(character.id)) if (pose.id === character.id || pose.lipSync) patches[pose.id] = { lipSync: { ...(pose.id === character.id ? { ...lip, charts, own } : pose.lipSync!), feel: { ...feel, ...patch } } };
    onPatchMany(patches);
  };
  /** Saves on the placed character, and remembers it for the character's next use. */
  const keep = (next: Partial<LipSync>) => {
    save(next);
    const now = { charts, own, ...next };
    setRemembered(now.charts);
    setRememberedOwn(now.own);
    if (fileKey) void rememberMouth(fileKey, now.charts, now.own);
  };
  const formName = form?.name.trim() || "";
  const taken = Boolean(formName) && (VISEMES.some((v) => v.toLowerCase() === formName.toLowerCase()) || own.some((one) => one.id !== form?.id && one.name.toLowerCase() === formName.toLowerCase()));
  const submitForm = () => {
    if (!form || !formName || taken) return;
    let id = form.id;
    while (!id || (!form.id && own.some((one) => one.id === id))) id = `own${Math.random().toString(36).slice(2, 8)}`;
    const made = { id, name: formName, letters: form.letters.trim() };
    keep({ own: form.id ? own.map((one) => (one.id === id ? made : one)) : [...own, made] });
    setSound(id);
    setForm(null);
  };
  const deleteOwn = (id: string) => { keep(withoutSound({ charts, keys: lip.keys, own }, id)); setSound("Neutral"); setForm(null); };
  const assign = (frame: number) => {
    const next = { ...charts, [item]: { ...chart, [sound]: frame } };
    keep({ charts: next });
    // On to the next sound with no drawing yet.
    const after = [...sounds.slice(sounds.indexOf(sound) + 1), ...sounds];
    setSound(after.find((v) => v !== sound && next[item][v] == null) || sound);
  };

  // What of this pose can follow the voice.
  const mouthKey = Object.keys(charts).filter((symbol) => Object.keys(charts[symbol]).length).join("|");
  const moves = useMemo(() => (state === "ready" && mouthKey ? handle.current?.talkMoves(mouthKey.split("|")) : null) || null, [state, mouthKey]);

  const frame = Math.round(playhead * fps);
  const ms = (frame / fps) * 1000;
  const here = keyAt(lip.keys, ms);
  const showing = visemeAt(lip.keys, frame / fps);
  const picture = (v: Viseme) => { const f = frameFor(chart, v, own); return f == null ? null : pictures[f] || null; };
  const step = (by: number) => onSeek(Math.max(0, frame + by) / fps);

  return (
    <FloatingWindow title="Lip Sync" name="lip" onClose={onClose}>
        <p className="cb-sound-name">{character.name}</p>
        {state === "reading" && <small>Reading the mouth drawings…</small>}
        {state === "failed" && <small>Lip Sync cannot read this character’s drawing.</small>}
        {state === "none" && <small>No mouth symbol with several drawings was found in this pose.</small>}
        {state === "ready" && <>
          {symbols.length > 1 && <label><span>Mouth</span>
            <select value={item} onChange={(e) => setItem(e.target.value)}>
              {symbols.map((s) => <option key={s.item} value={s.item}>{short(s.item)} (in {short(s.parent)}, {s.frames} frames)</option>)}
            </select>
          </label>}
          <div className="cb-lip-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "setup"} onClick={() => setTab("setup")}>Mouth Shapes</button>
            <button type="button" role="tab" aria-selected={tab === "sync"} onClick={() => setTab("sync")}>Lip Sync</button>
          </div>

          {tab === "setup" ? <>
            <small>1. Pick a sound. 2. Click the drawing for it below. {matched} of {sounds.length} matched.</small>
            <div className="cb-lip-grid">
              {sounds.map((v) => (
                <button type="button" key={v} className={v === sound ? "on" : ""} onClick={() => { setSound(v); setForm(null); }} title={hint(v)}>
                  {chart[v] != null && pictures[chart[v]!] ? <img src={pictures[chart[v]!]} alt="" /> : <i>?</i>}
                  <span>{soundName(v, own)}</span>
                </button>
              ))}
              {own.length < 40 && <button type="button" className="add" onClick={() => setForm({ id: "", name: "", letters: "" })} title="Make a sound of your own"><i>+</i><span>Add Sound</span></button>}
            </div>
            {form ? (
              <form className="cb-lip-form" onSubmit={(e) => { e.preventDefault(); submitForm(); }} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setForm(null); } }}>
                <label><span>Name</span><input autoFocus maxLength={12} value={form.name} placeholder="Ch" onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
                <label><span>Letters</span><input maxLength={60} value={form.letters} placeholder="च, छ, ch" onChange={(e) => setForm({ ...form, letters: e.target.value })} /></label>
                <small>{taken ? "There is already a sound with this name." : "Auto Lip Sync shows this mouth on these letters. Leave them empty for a shape you only place by hand."}</small>
                <div><button type="button" onClick={() => setForm(null)}>Cancel</button><button type="submit" className="main" disabled={!formName || taken}>{form.id ? "Save" : "Add"}</button></div>
              </form>
            ) : <>
              <small><b>{soundName(sound, own)}</b>: {hint(sound)}{chart[sound] == null && !isBuiltIn(sound) ? ` · no drawing yet, uses ${nearestTo(ownNow?.letters || "") || "Neutral"}` : ""}</small>
              {ownNow && <div className="cb-lip-own">
                <button type="button" onClick={() => setForm(ownNow)}>Edit Sound</button>
                <button type="button" className="danger" onClick={() => deleteOwn(ownNow.id)}>Delete Sound</button>
              </div>}
            </>}
            <div className="cb-lip-grid">
              {pictures.map((src, f) => (
                <button type="button" key={f} className={chart[sound] === f ? "on" : ""} onClick={() => assign(f)} aria-label={`Drawing ${f + 1}`}>
                  <img src={src} alt="" /><span>{f + 1}</span>
                </button>
              ))}
            </div>
            {matched > 0 && <small>A sound with no drawing uses the nearest one you have matched.</small>}
          </> : <>
            {!document.querySelector(".cb-phone") && <AutoLipSync sounds={audio} playhead={playhead} fps={fps} duration={duration} own={own} canRun={matched > 0} onScript={onScript}
              onVoice={(voice) => void putAuto(voice)} all={{ characters, usual: character.id, rowOf, onPatchMany }} />}
            {(lip.pitch?.length || lip.keys.some((key) => key[2])) ? <div className="cb-lip-feel">
              <small>How much the voice moves {character.name}:</small>
              <NumberBox label="Mouth" unit="%" value={feel.mouth} min={0} max={100} step={1} decimals={0} onChange={(mouth) => setFeel({ mouth })} />
              <NumberBox label="Head" unit="%" value={feel.head} min={0} max={100} step={1} decimals={0} onChange={(head) => setFeel({ head })} />
              <NumberBox label="Eyebrows" unit="%" value={feel.brows} min={0} max={100} step={1} decimals={0} onChange={(brows) => setFeel({ brows })} />
              {moves && !(moves.head && moves.brows) && <small className="warn">{!moves.mouth ? "This pose does not show the matched mouth." : moves.head ? "No separate eyebrows were found in this pose, so they stay still." : "No separate head was found in this pose, so only the mouth moves."}</small>}
            </div> : null}
            <div className="cb-lip-step">
              <button type="button" onClick={() => step(-1)} aria-label="One frame back">‹</button>
              <span>Frame {frame + 1} · <b>{soundName(showing, own)}</b></span>
              <button type="button" onClick={() => step(1)} aria-label="One frame on">›</button>
            </div>
            <small>Click a sound to place it at the playhead. It holds until the next one.</small>
            {!matched && <small>Match the mouth shapes first, or the mouth will not move.</small>}
            <div className="cb-lip-grid">
              {sounds.map((v) => (
                <button type="button" key={v} className={here?.[1] === v ? "on" : ""} title={hint(v)} onClick={() => save({ keys: setKey(lip.keys, ms, v) })}>
                  {picture(v) ? <img src={picture(v)!} alt="" /> : <i>?</i>}
                  <span>{soundName(v, own)}</span>
                </button>
              ))}
            </div>
            <button type="button" disabled={!here} onClick={() => save({ keys: removeKey(lip.keys, ms) })}>Remove Shape Here</button>
            <button type="button" className="danger" disabled={!lip.keys.length} onClick={() => save({ keys: [], pitch: [] })}>Clear All Shapes</button>
          </>}
        </>}
    </FloatingWindow>
  );
}
