"use client";

import AutoLipSync from "./AutoLipSync";
import FloatingWindow from "./FloatingWindow";
import { NumberBox } from "./SoundPanel";
import { useEffect, useMemo, useRef, useState } from "react";
import { createNativeCharacter, type MouthSymbol, type NativeCharacter } from "@/lib/native/character";
import { resolvePoseSource } from "@/lib/native/resolve";
import { MOODS, moodAt, setMood, withMoods, type Mood, type MoodFace, type MoodKey, FEEL, frameFor, isBuiltIn, keyAt, nearestTo, OWN_LIPS, removeKey, setKey, soundName, VISEME_HINTS, VISEMES, visemeAt, withoutSound, type LipSync, type MouthChart, type OwnSound, type Feel, type Viseme } from "@/lib/lipsync/mouth";
import { rememberMouth } from "@/lib/memory";
import { lentOf, lipSyncOf, moodsFor, moodsOf, mouthCharts, NO_MOUTH, savedMouths, type Saved } from "@/lib/lipsync/known";
import type { Stage } from "@/lib/lipsync/speakers";
import type { EditorObject } from "@/types";

type Props = {
  character: EditorObject;
  fps: number;
  playhead: number;
  /** Open inside the character's pose: the frames named are the scene's. */
  inPose?: boolean;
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
  /** Auto Lip Sync was put on. */
  onApplied?: () => void;
  onSeek: (seconds: number) => void;
  onClose: () => void;
};
const short = (item: string) => item.split("/").pop() || item;

/** A character's lip sync, in a floating window: its mouth drawings matched to the sounds once, then a mouth shape at the playhead. */
export default function LipSyncPanel({ character, fps, playhead, inPose = false, duration, sounds: audio, characters, rowOf, onScript, onPatch, onPatchMany, onApplied, onSeek, onClose }: Props) {
  const handle = useRef<NativeCharacter | null>(null);
  const [state, setState] = useState<"reading" | "ready" | "none" | "failed">("reading");
  const [symbols, setSymbols] = useState<MouthSymbol[]>([]);
  const [item, setItem] = useState("");
  const [pictures, setPictures] = useState<string[]>([]);
  /** What was matched by hand, saved with the character. */
  const [saved, setSaved] = useState<Saved>({ key: "", charts: {}, sets: {}, own: [] });
  /** The Add Sound / Edit Sound boxes; `id` empty: a new sound. */
  const [form, setForm] = useState<OwnSound | null>(null);
  const [tab, setTab] = useState<"setup" | "sync">("setup");
  const [sound, setSound] = useState<Viseme>("Neutral");

  const lip: LipSync = character.lipSync || { charts: {}, keys: [] };
  const keyOf = (symbol: string) => handle.current?.mouthKey(symbol) || "";
  const charts = useMemo(() => mouthCharts(symbols, lip.charts, saved, keyOf), [symbols, saved, lip.charts]);
  const own = useMemo(() => [...saved.own, ...(lip.own || []).filter((one) => !saved.own.some((kept) => kept.id === one.id))], [saved, lip.own]);
  const sounds: Viseme[] = [...VISEMES, ...own.map((one) => one.id)];
  const ownNow = own.find((one) => one.id === sound);
  const hint = (v: Viseme) => {
    if (isBuiltIn(v)) return VISEME_HINTS[v];
    return own.find((one) => one.id === v)?.letters || "placed by hand only (no letters)";
  };
  const chart: MouthChart = charts[item] || {};
  const matched = sounds.filter((v) => chart[v] != null).length;
  const mouth = symbols.find((one) => one.item === item), lent = useMemo(() => lentOf(symbols), [symbols]);
  /** The pose's own lips, which a lent mouth leaves in silence. */
  const ownLips = useMemo(() => (mouth?.lent ? handle.current?.mouthPictures((Object.entries(mouth.lent).find(([, one]) => !one.item) || Object.entries(mouth.lent)[0])[0], 1)[0] : null) || null, [mouth]);
  const pictureAt = (frame: number | null | undefined) => (frame == null ? null : frame === OWN_LIPS ? ownLips : pictures[frame] || null);
  const byHand = Object.keys(saved.charts[item] || {}).length > 0 || Object.keys(saved.sets[mouth?.key || ""] || {}).length > 0;

  // The character's own drawing, to find its mouth symbols and picture them.
  useEffect(() => {
    let alive = true;
    setState("reading");
    (async () => {
      const made = createNativeCharacter(character);
      const [ok, source] = await Promise.all([made.load().catch(() => false), resolvePoseSource(character.assetUrl!).catch(() => null)]);
      const known = source && await savedMouths(source.flaUrl);
      if (!alive) return;
      if (!ok || !known) { setState("failed"); return; }
      handle.current = made;
      const found = made.mouthSymbols();
      const all = mouthCharts(found, character.lipSync?.charts || {}, known, made.mouthKey);
      setSaved(known);
      setSymbols(found);
      const first = found.find((s) => s.auto && all[s.item]) || found.find((s) => all[s.item]) || found[0];
      setItem(first?.item || "");
      setState(first ? "ready" : "none");
      if (first && Object.keys(all[first.item] || {}).length > 2) setTab("sync");
    })();
    return () => { alive = false; };
  }, [character.id, character.assetUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setPictures(item && handle.current ? handle.current.mouthPictures(item) : []); }, [item, state]);

  const save = (next: Partial<LipSync>) => onPatch({ lipSync: { ...lip, charts, lent, own, ...next } });
  /** Who can speak, for Auto Lip Sync: this character with the mouths matched here. */
  const stage: Stage = { characters, rowOf, lipOf: async (pose) => (pose.id === character.id ? { ...lip, charts, lent, own } : lipSyncOf(pose)) };
  const feel = { ...FEEL, ...lip.feel };
  const setFeel = (patch: Partial<Feel>) => {
    const patches: Record<string, Partial<EditorObject>> = {};
    for (const pose of rowOf(character.id)) if (pose.id === character.id || pose.lipSync) patches[pose.id] = { lipSync: { ...(pose.id === character.id ? { ...lip, charts, lent, own } : pose.lipSync!), feel: { ...feel, ...patch } } };
    onPatchMany(patches);
  };
  // The other placed poses of this same character that are lip synced: a mouth corrected here is corrected on them too.
  const [others, setOthers] = useState<string[]>([]);
  const placed = [...new Map(characters.flatMap((one) => rowOf(one.id)).map((pose) => [pose.id, pose])).values()].filter((pose) => pose.id !== character.id && pose.lipSync && pose.assetUrl);
  const placedKey = placed.map((pose) => `${pose.id} ${pose.assetUrl}`).join("\n");
  useEffect(() => {
    let alive = true;
    void Promise.all(placed.map(async (pose) => ((await resolvePoseSource(pose.assetUrl!).catch(() => null))?.flaUrl.split("?")[0] === saved.key ? pose.id : "")))
      .then((ids) => { if (alive) setOthers(ids.filter(Boolean)); });
    return () => { alive = false; };
  }, [placedKey, saved.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const remember = (known: Saved, before: Saved) => {
    setSaved(known);
    if (!known.key) return;
    const sets = Object.fromEntries(Object.entries(known.charts).flatMap(([symbol, one]) => { const key = keyOf(symbol); return key ? [[key, known.sets[key] || one]] : []; }));
    for (const key of Object.keys(before.sets)) if (!known.sets[key]) sets[key] ||= {};
    void rememberMouth(known.key, known.charts, known.own, sets);
  };
  // What was saved goes back and forth with ⌘Z too: each step with what the character had then.
  const has = JSON.stringify([lip.charts, lip.own || []]);
  const steps = useRef<Array<{ has: string; saved: Saved }>>([]), at = useRef(0);
  useEffect(() => {
    const list = steps.current, now = list[at.current];
    if (!now || now.has === has) return;
    const to = [at.current - 1, at.current + 1].find((i) => list[i]?.has === has);
    if (to === undefined) { now.has = has; return; }
    at.current = to;
    remember(list[to].saved, now.saved);
  }, [has]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Saves on the placed character, and with the character for its next use. */
  const keep = (next: Partial<LipSync>, known: Saved, patches: Record<string, Partial<EditorObject>> = {}) => {
    const lipSync = { ...lip, charts, lent, own, ...next };
    steps.current = [...steps.current.slice(0, at.current), { has, saved }, { has: JSON.stringify([lipSync.charts, lipSync.own]), saved: known }];
    at.current = steps.current.length - 1;
    onPatchMany({ [character.id]: { lipSync }, ...patches });
    remember(known, saved);
  };
  const formName = form?.name.trim() || "";
  const taken = Boolean(formName) && (VISEMES.some((v) => v.toLowerCase() === formName.toLowerCase()) || own.some((one) => one.id !== form?.id && one.name.toLowerCase() === formName.toLowerCase()));
  const submitForm = () => {
    if (!form || !formName || taken) return;
    let id = form.id;
    while (!id || (!form.id && own.some((one) => one.id === id))) id = `own${Math.random().toString(36).slice(2, 8)}`;
    const made = { id, name: formName, letters: form.letters.trim() };
    const now = form.id ? own.map((one) => (one.id === id ? made : one)) : [...own, made];
    keep({ own: now }, { ...saved, own: now });
    setSound(id);
    setForm(null);
  };
  const deleteOwn = (id: string) => {
    const next = withoutSound({ charts, keys: lip.keys, own }, id), without = (of: Saved["charts"]) => withoutSound({ charts: of, keys: [] }, id).charts;
    keep(next, { ...saved, charts: without(saved.charts), sets: without(saved.sets), own: next.own || [] });
    setSound("Neutral");
    setForm(null);
  };
  const assign = (frame: number) => {
    const key = keyOf(item), same = (symbol: string) => symbol === item || Boolean(key && keyOf(symbol) === key);
    const put = (of: Record<string, MouthChart>) => Object.fromEntries(Object.entries(of).map(([symbol, one]) => [symbol, same(symbol) ? { ...one, [sound]: frame } : one]));
    const next = put({ ...charts, [item]: chart });
    // (Only what was matched by hand is saved; the rest stays what the app finds.)
    const mine = { ...(saved.sets[key] || saved.charts[item]), [sound]: frame };
    const moods = (of: LipSync) => (of.moods ? { moods: { ...of.moods, faces: Object.fromEntries(Object.entries(of.moods.faces).map(([mood, face]) => [mood, { ...face, charts: put(face.charts) }])) } } : {});
    const patches = Object.fromEntries(placed.filter((pose) => others.includes(pose.id)).map((pose) => [pose.id, { lipSync: { ...pose.lipSync!, charts: put(pose.lipSync!.charts), ...moods(pose.lipSync!) } }]));
    keep({ charts: next, ...moods(lip) }, { ...saved, own, charts: { ...put(saved.charts), [item]: mine }, sets: key ? { ...saved.sets, [key]: mine } : saved.sets }, patches);
    // On to the next sound with no drawing yet.
    const after = [...sounds.slice(sounds.indexOf(sound) + 1), ...sounds];
    setSound(after.find((v) => v !== sound && next[item][v] == null) || sound);
  };

  // Moods: the faces of the .fla named so, for this pose and for the other poses on its row.
  type Faces = Partial<Record<Mood, MoodFace>>;
  const [faces, setFaces] = useState<Faces | null>(null);
  const [looks, setLooks] = useState<Partial<Record<Mood, string>>>({});
  const [allPoses, setAllPoses] = useState(true);
  useEffect(() => {
    if (state !== "ready") return;
    const timer = window.setTimeout(() => {
      const made = handle.current!, found = moodsOf(made, saved), head = Object.values(found)[0]?.brows[0]?.head;
      setFaces(found);
      setLooks(head ? Object.fromEntries(MOODS.filter((mood) => mood === "Normal" || found[mood]).map((mood) => [mood, made.moodPicture(found[mood] || null, head)])) : {});
    }, 0);
    return () => window.clearTimeout(timer);
  }, [state, saved]);
  const row = rowOf(character.id), elsewhere = row.filter((pose) => pose.id !== character.id && pose.assetUrl), poseKey = (pose: EditorObject) => `${pose.id} ${pose.assetUrl}`;
  const known = useRef(new Map<string, Awaited<ReturnType<typeof moodsFor>>>()), asked = useRef(new Map<string, Promise<void>>());
  const ask = (pose: EditorObject) => {
    const key = poseKey(pose);
    if (!asked.current.has(key)) asked.current.set(key, moodsFor(pose).catch(() => null).then((made) => { known.current.set(key, made); }));
    return asked.current.get(key)!;
  };
  const elsewhereKey = elsewhere.map(poseKey).join("\n");
  useEffect(() => { if (allPoses && faces && Object.keys(faces).length) elsewhere.forEach((pose) => void ask(pose)); }, [allPoses, faces, elsewhereKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const latest = useRef({ lip, row });
  latest.current = { lip: { ...lip, charts, lent, own }, row };
  /** The moods changed on this pose, and on the others of the row (one step). */
  const changeMoods = (change: (keys: MoodKey[]) => MoodKey[]) => {
    if (!faces) return;
    const poses = allPoses ? elsewhere : [];
    const apply = () => {
      const { lip: now, row: there } = latest.current, patches: Record<string, Partial<EditorObject>> = { [character.id]: { lipSync: withMoods(now, change(now.moods?.keys || []), faces) } };
      for (const pose of there) {
        const made = poses.some((one) => one.id === pose.id) ? known.current.get(poseKey(pose)) : null;
        if (!made || !Object.keys(made.faces).length) continue;
        const had = pose.lipSync?.moods?.keys || [], keys = change(had);
        if (keys !== had) patches[pose.id] = { lipSync: withMoods(pose.lipSync || made.lip, keys, made.faces) };
      }
      onPatchMany(patches);
    };
    if (poses.every((pose) => known.current.has(poseKey(pose)))) apply();
    else void Promise.all(poses.map(ask)).then(apply);
  };
  // (Where the character shows, on all the poses or on this one: a mood put past its last frame would not be seen.)
  const spans = (allPoses ? row : [character]).map((pose) => {
    const from = Math.round(Math.max(0, Number(pose.startTime || 0)) * fps);
    return { pose, from, to: pose.actionDurationMs ? from + Math.max(1, Math.round((pose.actionDurationMs / 1000) * fps)) - 1 : Infinity };
  });
  const moodFrame = Math.max(Math.min(...spans.map((one) => one.from)), Math.min(Math.max(...spans.map((one) => one.to)), Math.round(playhead * fps))), moodMs = (moodFrame / fps) * 1000;
  // (The mood seen there may be another pose's.)
  const seen = spans.find(({ pose, from, to }) => from <= moodFrame && moodFrame <= to && Object.keys(known.current.get(poseKey(pose))?.faces || {}).length)?.pose;
  const moodKey = moodAt(seen ? seen.lipSync : lip, moodFrame / fps), mood: Mood = moodKey?.[1] || "Normal", strength = moodKey?.[2] ?? 100;
  const hasFaces = Boolean(faces && Object.keys(faces).length);

  // What of this pose can follow the voice.
  const mouthKey = Object.keys(charts).filter((symbol) => Object.keys(charts[symbol]).length).join("|");
  const moves = useMemo(() => (state === "ready" && mouthKey ? handle.current?.talkMoves([...mouthKey.split("|"), ...Object.keys(lent || {})], lent) : null) || null, [state, mouthKey]);

  const frame = Math.round(playhead * fps);
  const ms = (frame / fps) * 1000;
  const here = keyAt(lip.keys, ms);
  const showing = visemeAt(lip.keys, frame / fps);
  const picture = (v: Viseme) => { const f = frameFor(chart, v, own); return pictureAt(f); };
  const step = (by: number) => onSeek(Math.max(0, frame + by) / fps);

  return (
    <FloatingWindow title="Lip Sync" name="lip" onClose={onClose}>
        <p className="cb-sound-name">{character.name}</p>
        {state === "reading" && <small>Reading the mouth drawings…</small>}
        {state === "failed" && <small>Lip Sync cannot read this character’s drawing.</small>}
        {state === "none" && <small>{NO_MOUTH} It needs a mouth symbol with several drawings (closed, open, round, teeth), here or in another pose with the same head.</small>}
        {state === "ready" && <>
          {symbols.length > 1 && <label><span>Mouth</span>
            <select value={item} onChange={(e) => setItem(e.target.value)}>
              {symbols.map((s) => <option key={s.item} value={s.item}>{short(s.item)} (in {short(s.parent)}, {s.frames} frames)</option>)}
            </select>
          </label>}
          {faces && <div className="cb-lip-moods">
            <small><b>Mood</b>{hasFaces ? ` · from frame ${moodFrame + 1} until the next one` : ""}</small>
            <div>
              {MOODS.map((one) => (
                <button type="button" key={one} className={hasFaces && one === mood ? "on" : ""} disabled={!hasFaces || (one !== "Normal" && !faces[one])} aria-pressed={hasFaces && one === mood}
                  title={one === "Normal" ? "The pose’s own face" : faces[one] ? `${one} from the playhead on` : `No face for ${one} in this character’s .fla`} onClick={() => changeMoods((keys) => setMood(keys, moodMs, one, one === "Normal" ? 100 : strength))}>
                  {looks[one] ? <img src={looks[one]} alt="" /> : <i>?</i>}<span>{one}</span>
                </button>
              ))}
            </div>
            {hasFaces ? <>
              {moodKey && <NumberBox label="Eyebrows" unit="%" value={strength} min={0} max={200} step={1} decimals={0}
                onChange={(value) => changeMoods((keys) => (keys.some(([at, name]) => at === moodKey[0] && name === moodKey[1]) ? setMood(keys, moodKey[0], moodKey[1], value) : keys))} />}
              {row.length > 1 && <label className="cb-lip-hush"><input type="checkbox" checked={allPoses} onChange={(e) => setAllPoses(e.target.checked)} />All poses of {character.name} on this layer</label>}
            </> : <small>This character’s .fla has no mood faces for this pose. Add a head named “Happy …” and one named “Angry …” with their talking mouths, front and 3/4. Excited and Sad are made from them.</small>}
          </div>}
          <div className="cb-lip-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "setup"} onClick={() => setTab("setup")}>Mouth Shapes</button>
            <button type="button" role="tab" aria-selected={tab === "sync"} onClick={() => setTab("sync")}>Lip Sync</button>
          </div>

          {tab === "setup" ? <>
            {(byHand || (matched > 0 && mouth?.by)) && <small>{byHand ? "Your matching, saved with this character." : mouth?.by === "labels" ? "Matched from the labels or drawing names in the .fla file." : "Matched automatically by how the drawings look. Please check it."}</small>}
            {lent && <small>{character.name} talks here with the mouth of another pose; the pose’s own lips show in silence.</small>}
            <small>{matched > 0 && mouth?.by ? "To correct: pick a sound, then click its drawing below." : "1. Pick a sound. 2. Click the drawing for it below."} {matched} of {sounds.length} matched.</small>
            <div className="cb-lip-grid">
              {sounds.map((v) => (
                <button type="button" key={v} className={v === sound ? "on" : ""} onClick={() => { setSound(v); setForm(null); }} title={hint(v)}>
                  {pictureAt(chart[v]) ? <img src={pictureAt(chart[v])!} alt="" /> : <i>?</i>}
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
              <small><b>{soundName(sound, own)}</b>: {lent && sound === "Neutral" ? "the pose’s own lips (silence)" : hint(sound)}{chart[sound] == null && !isBuiltIn(sound) ? ` · no drawing yet, uses ${nearestTo(ownNow?.letters || "") || "Neutral"}` : ""}</small>
              {ownNow && <div className="cb-lip-own">
                <button type="button" onClick={() => setForm(ownNow)}>Edit Sound</button>
                <button type="button" className="danger" onClick={() => deleteOwn(ownNow.id)}>Delete Sound</button>
              </div>}
            </>}
            <div className="cb-lip-grid">
              {pictures.map((src, f) => (
                <button type="button" key={f} disabled={Boolean(lent) && sound === "Neutral"} className={chart[sound] === f ? "on" : ""} onClick={() => assign(f)} aria-label={`Drawing ${f + 1}`}>
                  <img src={src} alt="" /><span>{f + 1}</span>
                </button>
              ))}
            </div>
            {matched > 0 && <small>A sound with no drawing uses the nearest one you have matched.</small>}
          </> : <>
            <AutoLipSync sounds={audio} playhead={playhead} fps={fps} duration={duration} canRun={matched > 0} onScript={onScript}
              usual={character.id} stage={stage} onPatchMany={onPatchMany} onApplied={onApplied} />
            {(lip.pitch?.length || lip.keys.some((key) => key[2])) ? <div className="cb-lip-feel">
              <small>How much the voice moves {character.name}:</small>
              <NumberBox label="Mouth" unit="%" value={feel.mouth} min={0} max={100} step={1} decimals={0} onChange={(mouth) => setFeel({ mouth })} />
              <NumberBox label="Head" unit="%" value={feel.head} min={0} max={100} step={1} decimals={0} onChange={(head) => setFeel({ head })} />
              <NumberBox label="Eyebrows" unit="%" value={feel.brows} min={0} max={100} step={1} decimals={0} onChange={(brows) => setFeel({ brows })} />
              {moves?.chin && <small>The mouth is drawn together with the chin or beard here, so it opens only as drawn (Mouth % does nothing).</small>}
              {moves && !(moves.head && moves.brows) && <small className="warn">{!moves.mouth ? "This pose does not show the matched mouth." : moves.head ? "No separate eyebrows were found in this pose, so they stay still." : "No separate head was found in this pose, so only the mouth moves."}</small>}
            </div> : null}
            <div className="cb-lip-step">
              <button type="button" onClick={() => step(-1)} aria-label="One frame back">‹</button>
              <span>{inPose ? "Scene frame" : "Frame"} {frame + 1} · <b>{soundName(showing, own)}</b></span>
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
