"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Num } from "@/components/ControlBar";
import PanelClose from "@/components/PanelClose";
import { loadSound } from "@/lib/audio/player";
import { stepText } from "@/components/AutoLipSync";
import { listenToFile, voicesIn, type AutoStep, type Listened } from "@/lib/lipsync/auto";
import type { Html5CharacterLibraryAction, Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { loadMemory, onMemory, type Memory } from "@/lib/memory";
import { fillCharacter, type FilledCharacter } from "@/lib/smart/character";
import { backgroundBox } from "@/lib/scene/backgroundBox";
import { poseWalk } from "@/lib/smart/walk";
import { characterOf, pictureOf, poseFor, readScript, secondsFor, sideOf, spotsFor, timeline, walkPose, walksAway, walksIn, type Block, type Pose, type Script } from "@/lib/smart/script";
import { walkPath, type BackgroundSetup, type PlaceCharacter, type Placed, type PoseSetup, type Side, type Spot, type Walk } from "@/lib/smart/setup";
import { spanOf, type Cut } from "@/lib/smart/voices";
import { useMediaLibrary } from "@/lib/useMediaLibrary";
import type { SetupPicture } from "./SceneSetupDialog";

export type StoryBlock = Block & { libraryCharacter: Html5CharacterLibraryCharacter; action: Html5CharacterLibraryAction; setup: PoseSetup; ink: PlaceCharacter["ink"]; height: number; flip: boolean; spot: Spot;
  /** Walking in or out: where it is on its first and its last frame. */
  path?: { from: Placed; to: Placed };
  /** Held at this moment (ms) of the pose, not on its first drawing. */
  restMs?: number };
export type StoryScene = {
  title: string; picture: SetupPicture; setup: BackgroundSetup; /** In frames. */ length: number; blocks: StoryBlock[];
  /** What is said: by the blocks' `line`. `voice`: the frames of its recording (lines said together have the same one). */
  lines: { who: string; character: string; text: string; /** In frames of the scene. */ from: number; to: number; voice?: { file: number; from: number; to: number } }[];
};
/** A recording of the script, as chosen and as heard. */
export type Recording = { file: File; url: string; listened: Listened };
/** A storyboard already in the project. */
export type BuiltStory = { id: string; scenes: number };
type Props = {
  projectId: string; fps: number; stage: { width: number; height: number };
  characters: Html5CharacterLibraryCharacter[];
  scenePictures: SetupPicture[];
  built: BuiltStory[];
  onSetUpScene: (picture: SetupPicture) => void;
  onSetUpCharacter: (character: Html5CharacterLibraryCharacter) => void;
  /** Makes the scenes; false: it did not work (said elsewhere). */
  onBuild: (scenes: StoryScene[], recordings: Recording[]) => Promise<boolean>;
  onRemove: (story: BuiltStory) => Promise<void>;
  onClose: () => void;
};

const LEFT_OUT = "-";
/** As the upload takes them. */
const MAX_MB = 30;
const EXAMPLE = "SCENE 1: Street\n(Titu on the left)\nTitu (thumbs up): Chai garam!\nSharma ji: [walks in]\nSharma ji: Ek chai pilao!";
const textKey = (projectId: string) => `cb-storyboard-script-${projectId}`;
const savedText = (projectId: string) => { try { return window.localStorage.getItem(textKey(projectId)) || ""; } catch { return ""; } };
const clock = (seconds: number) => `${Math.floor(Math.round(seconds) / 60)}:${String(Math.round(seconds) % 60).padStart(2, "0")}`;

/** Script to storyboard: paste a script, check what was read, build one scene for each of its scenes (lib/smart/script). */
export default function StoryboardDialog({ projectId, fps, stage, characters, scenePictures, built, onSetUpScene, onSetUpCharacter, onBuild, onRemove, onClose }: Props) {
  const [text, setText] = useState(() => savedText(projectId));
  const [script, setScript] = useState<Script | null>(null);
  const [memory, setMemory] = useState<Memory | null>(null);
  const [filled, setFilled] = useState<Record<string, FilledCharacter>>({});
  // What the user changed in the table: by the script's name, by scene, and by line.
  const [cast, setCast] = useState<Record<string, string>>({});
  const [urls, setUrls] = useState<Record<number, string>>({});
  const [spots, setSpots] = useState<Record<string, string>>({});
  const [poses, setPoses] = useState<Record<string, string>>({});
  const [seconds, setSeconds] = useState<Record<string, number>>({});
  const [sides, setSides] = useState<Record<string, Side>>({});
  /** How the walking poses walk, by character and pose (null: it does not); the background pictures' own sizes, by address. */
  const [walks, setWalks] = useState<Record<string, Record<string, Walk | null>>>({});
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const [busy, setBusy] = useState(false);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [cuts, setCuts] = useState<Record<string, Cut & { file: number }>>({});
  const [listening, setListening] = useState<{ name: string; step: AutoStep } | null>(null);
  const [soundNote, setSoundNote] = useState("");
  const picker = useRef<HTMLInputElement>(null), alive = useRef(true), playing = useRef<{ context: AudioContext; source?: AudioBufferSourceNode } | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; void playing.current?.context.close(); playing.current = null; }; }, []);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => { root.current?.focus(); }, []);
  useEffect(() => { void loadMemory().then(setMemory); return onMemory(setMemory); }, []);
  const type = (next: string) => { setText(next); try { window.localStorage.setItem(textKey(projectId), next); } catch { /* not kept */ } };
  const read = () => {
    setScript(readScript(text, (name) => Boolean(characterOf(name, characters))));
    setCast({}); setUrls({}); setSpots({}); setPoses({}); setSeconds({}); setSides({});
  };

  /** Said with the line before it, in the same words: one voice for both. */
  const sameVoice = (s: number, l: number) => Boolean(script && l > 0 && script.scenes[s].lines[l].together && script.scenes[s].lines[l].text === script.scenes[s].lines[l - 1].text);
  // Where the lines are in the recordings; again when the script is read again.
  useEffect(() => {
    let gone = false;
    if (!script || !recordings.length) { setCuts({}); return; }
    const lines = script.scenes.flatMap((scene, s) => scene.lines.flatMap((line, l) => (line.text && !sameVoice(s, l) ? [{ who: line.who, text: line.text, scene: s, key: `${s}:${l}` }] : [])));
    void voicesIn(recordings.map((one) => one.listened), lines, fps).then((found) => {
      if (gone) return;
      const made: typeof cuts = {};
      found.forEach((cut, i) => { if (cut) made[lines[i].key] = cut; });
      script.scenes.forEach((scene, s) => scene.lines.forEach((_, l) => { if (sameVoice(s, l) && made[`${s}:${l - 1}`]) made[`${s}:${l}`] = made[`${s}:${l - 1}`]; }));
      setCuts(made);
      setSeconds((now) => Object.fromEntries(Object.entries(now).filter(([key]) => !made[key]))); // their voices say how long they are
    }).catch((error) => { if (!gone) setSoundNote(error instanceof Error ? error.message : "The voices could not be matched."); });
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script, recordings, fps]);
  const addVoices = async (files: File[]) => {
    setSoundNote("");
    const notes: string[] = [];
    for (const file of files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      if (file.size > MAX_MB * 1024 * 1024) { notes.push(`${file.name} is over ${MAX_MB} MB. Save it as MP3 or as a 16 bit WAV.`); continue; }
      const url = URL.createObjectURL(file);
      try {
        const listened = await listenToFile(url, fps, (step) => { if (alive.current) setListening({ name: file.name, step }); });
        if (!alive.current) { URL.revokeObjectURL(url); return; }
        setRecordings((now) => [...now, { file, url, listened }]);
      } catch (error) { URL.revokeObjectURL(url); notes.push(`${file.name}: ${error instanceof Error ? error.message : "could not be read."}`); }
      if (!alive.current) return;
    }
    setListening(null);
    setSoundNote(notes.join(" "));
  };
  const hear = async (cut: Cut & { file: number }) => {
    const sound = await loadSound(recordings[cut.file].url);
    if (!sound || !alive.current) return;
    const now = (playing.current ||= { context: new AudioContext() });
    now.source?.stop();
    now.source = now.context.createBufferSource();
    now.source.buffer = sound.buffer; now.source.connect(now.context.destination);
    now.source.start(0, cut.from / fps, (Math.min(cut.next, cut.end + 3) - cut.from) / fps);
  };

  const library = useMediaLibrary("backgrounds").items;
  const setups = memory?.smart?.backgrounds || {};
  const pictures = [...library.map((item) => ({ url: item.url, name: item.name })), ...scenePictures, ...Object.entries(setups).map(([url, saved]) => ({ url, name: saved.name }))]
    .filter((one, i, all) => all.findIndex((other) => other.url === one.url) === i);

  const names = useMemo(() => [...new Map((script?.scenes || []).flatMap((scene) => scene.lines.map((line) => [line.who.toLowerCase(), line.who] as const))).entries()], [script]);
  const whoIs = (name: string) => cast[name.toLowerCase()] ?? characterOf(name, characters);
  const castIds = [...new Set(names.map(([, name]) => whoIs(name)).filter((id) => id && id !== LEFT_OUT))].join("\n");

  // The poses of who is in it, measured (again after a setup is saved).
  useEffect(() => {
    if (!memory || !castIds) return;
    let gone = false;
    void (async () => {
      for (const id of castIds.split("\n")) {
        const character = characters.find((one) => one.id === id);
        if (!character) continue;
        const made = await fillCharacter(character, memory.smart?.characters[id]);
        if (gone) return;
        setFilled((now) => ({ ...now, [id]: made }));
      }
    })();
    return () => { gone = true; };
  }, [castIds, characters, memory]);

  // Who walks in or out: each pose that may be a walk (a step or two long) is looked at once.
  const walkers = [...new Set((script?.scenes || []).flatMap((scene) => scene.lines.filter((line) => walksIn(line) || walksAway(line)).map((line) => whoIs(line.who))).filter((id) => id && id !== LEFT_OUT))].join("\n");
  useEffect(() => {
    let gone = false;
    void (async () => {
      for (const id of walkers.split("\n")) {
        const character = characters.find((one) => one.id === id), made = filled[id];
        if (!character || !made || walks[id]) continue;
        const found: Record<string, Walk | null> = {};
        for (const action of character.actions) if (made.inks[action.id] && (made.setup.poses[action.id].kind === "walking" || Number(action.durationMs) <= 2200)) found[action.id] = await poseWalk(action.assetUrl, Number(action.durationMs) || 1200, Number(action.fps) || 30);
        if (gone) return;
        setWalks((now) => ({ ...now, [id]: found }));
      }
    })();
    return () => { gone = true; };
  }, [walkers, filled, walks, characters]);

  const posesOf = (id: string): Pose[] => {
    const made = filled[id], character = characters.find((one) => one.id === id);
    return made && character ? character.actions.filter((action) => made.inks[action.id] && made.setup.poses[action.id].kind !== "face").map((action) => ({ id: action.id, name: action.actionName, walk: walks[id]?.[action.id], ...made.setup.poses[action.id] })) : [];
  };
  const scenes = (script?.scenes || []).map((scene, s) => {
    const picture = pictures.find((one) => one.url === urls[s]) || pictureOf(scene, pictures);
    const setup = picture ? setups[picture.url] : undefined;
    const lines = scene.lines.map((line, l) => ({ line, key: `${s}:${l}`, id: whoIs(line.who) })).filter((one) => one.id !== LEFT_OUT);
    const inIt = [...new Set(lines.map((one) => one.id).filter(Boolean))];
    const where = setup ? spotsFor(setup, scene.notes, inIt.map((id) => ({ id, names: [...new Set(lines.filter((one) => one.id === id).map((one) => one.line.who))] })),
      Object.fromEntries(inIt.map((id) => [id, spots[`${s}:${id}`] || ""]))) : {};
    const size = picture && sizes[picture.url], box = size && backgroundBox({ sourceWidth: size.width || undefined, sourceHeight: size.height || undefined }, stage);
    const frame = box && { left: (stage.width - box.width) / 2, top: (stage.height - box.height) / 2, ...box };
    /** How a character as set up stands in a pose, for the placing rules. */
    const standing = (id: string, pose: string): PlaceCharacter | null => {
      const made = filled[id], action = characters.find((one) => one.id === id)?.actions.find((one) => one.id === pose);
      return made && action && where[id] ? { height: made.setup.height, flip: made.setup.flip, pose: made.setup.poses[pose], ink: made.inks[pose]!, sourceWidth: action.sourceWidth, sourceHeight: action.sourceHeight, spot: where[id] } : null;
    };
    const rows = lines.map((one) => {
      const mine = one.id ? posesOf(one.id) : [], auto = mine.length ? poseFor(one.line, mine, inIt.length > 1) : { pose: "", missing: false }, picked = mine.find((pose) => pose.id === poses[one.key])?.id;
      return { ...one, mine, pose: picked || auto.pose, missing: auto.missing && !picked, cut: cuts[one.key] as (Cut & { file: number }) | undefined };
    }).map((row) => {
      // Coming in or going out: with which pose, from or to which side, and how long its steps take.
      const way = walksIn(row.line) ? "in" as const : walksAway(row.line) ? "out" as const : null, walking = way && walkPose(row.pose, row.mine, way === "out"), who = walking && standing(row.id, walking.id);
      const path = way && setup && frame && who ? walkPath(setup, frame, stage, who, walking!.walk!, way, sides[row.key] || sideOf(row.line, scene.notes)) : null;
      return { ...row, way, walking, path, fixedSide: Boolean(who && !who.flip) };
    }).map((row, i, all) => {
      const { cut } = row, next = all.slice(i + 1).find((other) => !other.cut || !cut || other.cut !== cut)?.cut;
      const usual = cut ? spanOf(cut, next && cut && next.file === cut.file ? next : undefined, fps) / fps : row.path && !row.line.text ? Math.ceil(row.path.seconds * 10) / 10 : secondsFor(row.line), least = cut ? (cut.end - cut.from) / fps : 0.2;
      return { ...row, least, seconds: Math.max(least, seconds[row.key] ?? usual) };
    });
    const crowded = Boolean(setup) && new Set(Object.values(where).map((spot) => spot.id)).size < inIt.length;
    const plan = rows.length && rows.every((row) => row.pose)
      ? timeline(rows.map((row) => ({ character: row.id, pose: row.pose, seconds: row.seconds, together: row.line.together, enters: walksIn(row.line), leaves: walksAway(row.line), speaks: Boolean(row.line.text),
        ...(row.path ? { walk: { pose: row.walking!.id, frames: Math.max(2, Math.round(row.path.seconds * fps)) } } : {}) })), posesOf, fps) : null;
    return { scene, picture, setup, inIt, where, rows, crowded, plan, standing, frame };
  });
  const unsized = scenes.flatMap((one) => (one.picture && !sizes[one.picture.url] ? [one.picture.url] : []))[0];
  useEffect(() => {
    if (!unsized) return;
    const image = new Image(), done = () => setSizes((now) => ({ ...now, [unsized]: { width: image.naturalWidth || 0, height: image.naturalHeight || 0 } }));
    image.onload = done; image.onerror = done; image.src = unsized;
    return () => { image.onload = null; image.onerror = null; };
  }, [unsized]);
  const waiting = !memory || castIds.split("\n").some((id) => id && !filled[id]) || Boolean(unsized) || walkers.split("\n").some((id) => id && !walks[id] && characters.some((one) => one.id === id));
  const used = scenes.filter((one) => one.rows.length);
  const problem = !script ? "" : !used.length ? "No lines were found. Write them as “Titu: Chai garam!”"
    : names.some(([, name]) => !whoIs(name)) ? "Choose who is who first."
    : waiting ? "Looking at the poses…"
    : listening ? "Listening to the voices…"
    : used.some((one) => !one.picture) ? "Choose a background for every scene."
    : used.some((one) => !one.setup?.spots.length) ? "Set up the backgrounds marked in red."
    : used.some((one) => !one.plan) ? "A character has no pose that can be placed." : "";
  const total = used.reduce((sum, one) => sum + (one.plan ? one.plan.length / fps : 0), 0);

  const spoken = used.flatMap((one) => one.rows).filter((row) => row.line.text), voiced = spoken.filter((row) => row.cut).length;

  /** Where a walk of the plan begins and ends: a walk cut short starts (or stops) on the way. */
  const pathOf = (one: (typeof scenes)[number], block: Block) => {
    const { way, share } = block.moves!, mine = one.rows.filter((row) => row.id === block.character && row.way === way && row.path);
    // (Its own line, or the one it comes in for.)
    const row = mine.find((other) => { const span = one.plan!.spans[one.rows.indexOf(other)]; return way === "in" ? span.to >= block.to : span.from <= block.from && span.to >= block.from; }) || mine[0], { out, on } = row.path!;
    const mix = (a: number, b: number) => a + (b - a) * share, far: Placed = { ...out, x: mix(on.x, out.x), y: mix(on.y, out.y), scale: mix(on.scale, out.scale) };
    return way === "in" ? { from: far, to: on } : { from: on, to: far };
  };
  const build = async () => {
    if (problem || busy) return;
    setBusy(true);
    const made = await onBuild(used.map((one): StoryScene => ({
      title: one.picture!.name, picture: one.picture!, setup: one.setup!, length: one.plan!.length,
      lines: one.rows.map((row, i) => ({ who: row.line.who, character: row.id, text: row.line.text, ...one.plan!.spans[i], ...(row.cut ? { voice: { file: row.cut.file, from: row.cut.from, to: Math.min(row.cut.next, row.cut.from + Math.round(row.seconds * fps)) } } : {}) })),
      blocks: one.plan!.blocks.map((block) => {
        const character = characters.find((item) => item.id === block.character)!, { setup, inks } = filled[block.character];
        return { ...block, libraryCharacter: character, action: character.actions.find((action) => action.id === block.pose)!, setup: setup.poses[block.pose], ink: inks[block.pose]!, height: setup.height, flip: setup.flip, spot: one.where[block.character],
          ...(block.rest ? { restMs: walks[block.character]?.[block.pose]?.rest } : {}), ...(block.moves ? { path: pathOf(one, block) } : {}) };
      }),
    })), recordings);
    setBusy(false);
    if (made) onClose();
  };
  const remove = async (story: BuiltStory) => { setBusy(true); await onRemove(story); setBusy(false); };

  return (
    <div className="cb-cp-modal" onPointerDown={(event) => { if (event.target === event.currentTarget && !busy && !text.trim()) onClose(); }}>
      <div ref={root} tabIndex={-1} className="cb-smart-dialog cb-smart-story" role="dialog" data-keep-in-view aria-modal="true" aria-label="Storyboard"
        onKeyDown={(event) => { event.stopPropagation(); if (event.key === "Escape" && !busy) { event.preventDefault(); onClose(); } }}>
        <header><PanelClose onClose={onClose} label="Cancel" />Storyboard</header>
        {!script ? <>
          {built.map((story, i) => (
            <div key={story.id} className="cb-smart-row cb-smart-built"><span>{built.length > 1 ? `Storyboard ${i + 1}` : "A storyboard"} is in this project: {story.scenes} scene{story.scenes === 1 ? "" : "s"}.</span>
              <button type="button" disabled={busy} onClick={() => void remove(story)}>Remove this storyboard</button></div>
          ))}
          <p className="cb-smart-note">Paste your script. Each scene starts with “SCENE 1: Street” (the background&apos;s name), each line with who speaks. A pose in ( ) and an action in [ ] are optional, like [walks in from the left] or [walks away].</p>
          <textarea className="cb-smart-script" aria-label="Script" spellCheck={false} data-nospell value={text} placeholder={EXAMPLE} onChange={(event) => type(event.target.value)} />
        </> : <div className="cb-smart-check-list">
          <section className="cb-smart-names">
            {names.map(([key, name]) => {
              const id = whoIs(name), character = characters.find((one) => one.id === id);
              return (
                <div key={key} className={id ? "" : "cb-smart-bad"}>
                  <b>{name}</b>
                  <select aria-label={`${name} is`} value={id} onChange={(event) => setCast((now) => ({ ...now, [key]: event.target.value }))}>
                    {!id && <option value="">Who is this?</option>}
                    {characters.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
                    <option value={LEFT_OUT}>Leave out</option>
                  </select>
                  <button type="button" disabled={!character} onClick={() => character && onSetUpCharacter(character)}>Set up character</button>
                </div>
              );
            })}
          </section>
          <section className="cb-smart-voices">
            <input ref={picker} type="file" accept="audio/*" multiple hidden onChange={(event) => { const files = [...(event.target.files || [])]; event.target.value = ""; if (files.length) void addVoices(files); }} />
            <button type="button" disabled={Boolean(listening) || busy} onClick={() => picker.current?.click()}>♪ Add voices</button>
            {listening ? <span role="status">{listening.name}: {stepText(listening.step)}</span> : !recordings.length && <span>One recording of the whole script, or one for each scene or line. Times and lip sync then follow the voices.</span>}
            {recordings.map((one, i) => {
              const lines = spoken.filter((row) => row.cut?.file === i).length;
              return <span key={one.url} className={`cb-smart-voice ${lines ? "" : "cb-smart-bad"}`} title={one.file.name}><b>{one.file.name}</b>{lines ? `${lines} line${lines === 1 ? "" : "s"}` : "no line of this script"}
                <button type="button" aria-label={`Remove ${one.file.name}`} disabled={busy || Boolean(listening)} onClick={() => { URL.revokeObjectURL(one.url); setRecordings((now) => now.filter((other) => other !== one)); }}>×</button></span>;
            })}
            {soundNote && <em role="status">{soundNote}</em>}
          </section>
          {scenes.map((one, s) => one.rows.length > 0 && (
            <section key={s} className="cb-smart-story-scene" data-scene={s + 1}>
              <div className={`cb-smart-story-head ${one.picture && one.setup?.spots.length ? "" : "cb-smart-bad"}`}>
                <b title={one.scene.title}>Scene {s + 1}</b>
                <select aria-label={`Scene ${s + 1}: background`} value={one.picture?.url || ""} onChange={(event) => setUrls((now) => ({ ...now, [s]: event.target.value }))}>
                  {!one.picture && <option value="">{one.scene.title ? `No background called “${one.scene.title}”` : "Choose a background"}</option>}
                  {pictures.map((picture) => <option key={picture.url} value={picture.url}>{picture.name}</option>)}
                </select>
                <button type="button" disabled={!one.picture} onClick={() => one.picture && onSetUpScene(one.picture)}>Set up scene</button>
                <span>{!one.picture ? "" : !one.setup ? "Not set up yet" : !one.setup.spots.length ? "Has no spots" : one.plan ? clock(one.plan.length / fps) : ""}</span>
              </div>
              {one.setup && one.setup.spots.length > 0 && <div className="cb-smart-story-spots">
                {one.inIt.map((id) => (
                  <label key={id}>{characters.find((item) => item.id === id)?.name}
                    <select aria-label={`Scene ${s + 1}: ${characters.find((item) => item.id === id)?.name} stands`} value={one.where[id]?.id || ""} onChange={(event) => setSpots((now) => ({ ...now, [`${s}:${id}`]: event.target.value }))}>
                      {one.setup!.spots.map((spot) => <option key={spot.id} value={spot.id}>{spot.name}</option>)}
                    </select>
                  </label>
                ))}
                {one.crowded && <em>More characters than spots: some stand on the same one. Add spots in Set up scene.</em>}
              </div>}
              {one.rows.map((row) => (
                <div key={row.key} className={`cb-smart-line ${row.missing ? "cb-smart-bad" : ""}`}>
                  <b>{row.line.who}</b>
                  {row.mine.length ? <select aria-label={`${row.line.who}: pose`} value={row.pose} title={row.missing ? `There is no pose “${row.line.pose}”` : undefined} onChange={(event) => setPoses((now) => ({ ...now, [row.key]: event.target.value }))}>
                    {row.mine.map((pose) => <option key={pose.id} value={pose.id}>{pose.name}</option>)}
                  </select> : <small>{row.id ? "Looking…" : ""}</small>}
                  <div className="cb-smart-said">
                    {row.path ? <button type="button" disabled={row.fixedSide} title={row.fixedSide ? "This character may not be mirrored, so it walks only this way" : "Click for the other side"} onClick={() => setSides((now) => ({ ...now, [row.key]: row.path!.side === "left" ? "right" : "left" }))}>{row.way === "in" ? "in from the" : "out to the"} {row.path.side}</button>
                      : row.way && row.mine.length > 0 && !waiting && one.setup && <small title="Set up character: choose “Walking” for a pose that walks">no walking pose</small>}
                    <span title={row.line.text || row.line.action}>{row.line.together ? "＋ " : ""}{row.line.text || `[${row.line.action || "no words"}]`}</span>
                  </div>
                  {row.cut ? <button type="button" className="cb-smart-hear" aria-label={`Hear ${row.line.who}: ${row.line.text}`} title={row.cut.fit < 0.5 ? "Hear this line (it sounds different from the script)" : "Hear this line"} onClick={() => void hear(row.cut!)}>{row.cut.fit < 0.5 ? "▶ ?" : "▶"}</button>
                    : <small>{recordings.length && row.line.text && !listening ? "no voice" : ""}</small>}
                  <Num label={`${row.line.who}: seconds`} unit="s" min={Math.round(row.least * 10) / 10} max={60} decimals={1} step={0.1} value={Math.round(row.seconds * 10) / 10} onChange={(value) => setSeconds((now) => ({ ...now, [row.key]: value }))} />
                </div>
              ))}
            </section>
          ))}
          {script.unused.length > 0 && <details className="cb-smart-unused"><summary>Not used: {script.unused.length} line{script.unused.length === 1 ? "" : "s"}</summary>{script.unused.map((line, i) => <p key={i}>{line}</p>)}</details>}
        </div>}
        <div className="cb-smart-foot">
          {script && <><button type="button" className="cb-smart-back" disabled={busy} onClick={() => setScript(null)}>Back to the script</button>
            <span role="status">{busy ? "Building…" : problem || `${used.length} scene${used.length === 1 ? "" : "s"}, ${clock(total)}${recordings.length ? `, ${voiced} of ${spoken.length} lines with a voice` : ""}`}</span></>}
          <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
          {script ? <button type="button" className="cb-smart-ok" disabled={Boolean(problem) || busy} onClick={() => void build()}>Build</button>
            : <button type="button" className="cb-smart-ok" disabled={!text.trim() || busy} onClick={read}>Read script</button>}
        </div>
      </div>
    </div>
  );
}
