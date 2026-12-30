"use client";

import { useEffect, useRef, useState } from "react";
import { lineFor, listenTo, type AutoStep } from "@/lib/lipsync/auto";
import { namesIn, onRowOf, patchesFor, voicesFor, whoIs, type Cast, type Spoken, type Stage } from "@/lib/lipsync/speakers";
import { scriptLines, withSpeakers } from "@/lib/lipsync/speech";
import type { EditorObject } from "@/types";
import { Hush, stepText } from "./AutoLipSync";
import LipCast from "./LipCast";

type Row = { off?: boolean; script: string; speaker: string };
type Props = {
  /** Auto Lip Sync was put on. */
  onApplied?: () => void;
  sounds: EditorObject[];
  stage: Stage;
  /** The window's character: speaks where nothing else is chosen. */
  usual: string;
  fps: number;
  duration: number;
  /** Which character each name of the script is; whether who only listens keeps the lips closed. */
  cast: Cast; onCast: (cast: Cast) => void;
  hush: boolean; onHush: (on: boolean) => void;
  onPatchMany: (patches: Record<string, Partial<EditorObject>>) => void;
};

/** Auto Lip Sync for every sound of the scene in one go; one script pasted for all, each sound finds its own line. */
export default function AutoLines(props: Props) {
  const { sounds, stage, usual, fps, duration, cast, onCast, hush, onHush } = props, { characters } = stage;
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [script, setScript] = useState("");
  const [now, setNow] = useState<{ id: string; at: number; of: number; step: AutoStep } | null>(null);
  const [notes, setNotes] = useState<Record<string, { text: string; bad?: boolean }>>({});
  const alive = useRef(true), latest = useRef(props);
  latest.current = props;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const speakerOf = (id: string | undefined) => onRowOf(stage, id);
  const rowOf = (sound: EditorObject): Row => rows[sound.id] || { script: sound.audioScript || "", speaker: speakerOf(sound.audioSpeaker) || speakerOf(usual) || characters[0]?.id || "" };
  const set = (sound: EditorObject, patch: Partial<Row>) => setRows((all) => ({ ...all, [sound.id]: { ...rowOf(sound), ...all[sound.id], ...patch } }));
  /** Several people speak in this sound, by the names in its script. */
  const shared = (row: Row) => namesIn(scriptLines(row.script)).length > 1;
  const chosen = sounds.filter((sound) => !rowOf(sound).off).sort((a, b) => Number(a.startTime || 0) - Number(b.startTime || 0));

  const run = async () => {
    setNotes({});
    const lines = withSpeakers(scriptLines(script)), said: typeof notes = {};
    // Fresh every time: the scene may have been changed while the sounds were listened to.
    const made: Array<{ sound: EditorObject; row: Row; spoken: Spoken; was: string }> = [];
    // The line of the script the sounds have come to.
    let spokenTo = 0;
    for (const [i, sound] of chosen.entries()) {
      const row = { ...rowOf(sound) };
      try {
        const listened = await listenTo({ sound, fps, duration, onStep: (step) => { if (alive.current) setNow({ id: sound.id, at: i + 1, of: chosen.length, step }); } });
        if (!alive.current) return;
        const found = lines.length ? await lineFor(listened, lines, spokenTo) : null;
        if (found) {
          spokenTo = found.to;
          const own = lines.slice(found.from, found.to), names = namesIn(own);
          // (Several speakers: their names stay in the sound's own script.)
          row.script = own.map((one) => (names.length > 1 && one.who ? `${one.who}: ${one.text}` : one.text)).join("\n");
          if (names.length === 1) row.speaker = whoIs(names[0], namesIn(lines), latest.current.stage, cast, row.speaker) || row.speaker;
        }
        if (!row.speaker) { said[sound.id] = { text: "Choose who speaks.", bad: true }; set(sound, row); continue; }
        const spoken = await voicesFor({ sound, listened, script: row.script, fps, stage: latest.current.stage, cast, usual: row.speaker });
        const mute = spoken.mute.length ? `${spoken.mute.join(" and ")}: this pose has no matched talking mouth. Click the character and open Lip Sync to see it.` : "";
        if (!spoken.voices.length) { said[sound.id] = { text: mute || "Nobody of this scene speaks here. Choose who is who above.", bad: true }; set(sound, row); continue; }
        made.push({ sound, row, spoken, was: speakerOf(sound.audioSpeaker) });
        const { voice } = spoken.voices[0], who = spoken.shared ? ` ${spoken.voices.map((one) => characters.find((other) => other.id === one.speaker)?.name).join(" and ")} speak by the names.` : "";
        said[sound.id] = row.script.trim() && !spoken.byScript ? { text: "This line does not match the sound, so I went by the sound alone.", bad: true }
          : lines.length && !found && !row.script.trim() ? { text: "No line of the script matches, so I went by the sound alone.", bad: true }
            : { text: `Done: frames ${voice.start + 1} to ${voice.start + voice.frames.length}.${who}${mute ? ` ${mute}` : ""}`, bad: Boolean(mute) };
        set(sound, row);
      } catch (error) { said[sound.id] = { text: error instanceof Error ? error.message : "Auto Lip Sync did not work.", bad: true }; }
      if (!alive.current) return;
      setNotes({ ...said });
    }
    if (made.length) {
      const patches = await patchesFor(made, latest.current.stage, fps, hush);
      if (!alive.current) return;
      for (const { sound, row, spoken } of made) patches[sound.id] = { audioScript: row.script.trim(), audioSpeaker: spoken.voices[0].speaker };
      latest.current.onPatchMany(patches);
      latest.current.onApplied?.();
    }
    setNotes(said);
    setNow(null);
  };

  return <>
    <textarea rows={3} value={script} disabled={Boolean(now)} aria-label="Whole script" onChange={(e) => setScript(e.target.value)}
      placeholder={"Paste the whole script here, each line on its own. Every sound finds its own line.\nDhruv: … at the start of a line also chooses who speaks."} />
    <LipCast script={[script, ...chosen.map((sound) => rowOf(sound).script).filter((text) => namesIn(scriptLines(text)).length > 1)].join("\n")} stage={stage} cast={cast} usual={speakerOf(usual)} disabled={Boolean(now)} onCast={onCast} />
    {characters.length > 1 && <Hush on={hush} disabled={Boolean(now)} onChange={onHush} />}
    <div className="cb-lip-lines">
      {sounds.map((sound) => {
        const row = rowOf(sound), note = notes[sound.id], start = Math.max(0, Math.round(Number(sound.startTime || 0) * fps)) + 1;
        return (
          <div key={sound.id} className={row.off ? "off" : now?.id === sound.id ? "now" : ""}>
            <label><input type="checkbox" checked={!row.off} disabled={Boolean(now)} onChange={(e) => set(sound, { off: !e.target.checked })} /><b title={sound.name}>{sound.name}</b><em>frame {start}</em></label>
            {!row.off && <>
              {shared(row) ? <em className="by">Several people, by the names in the script</em> : <select aria-label={`Who speaks ${sound.name}`} value={row.speaker} disabled={Boolean(now)} onChange={(e) => set(sound, { speaker: e.target.value })}>
                {characters.map((one, i) => <option key={one.id} value={one.id}>{one.name}{characters.some((other, k) => k !== i && other.name === one.name) ? ` (${i + 1})` : ""}</option>)}
              </select>}
              <textarea rows={1} aria-label={`Script of ${sound.name}`} placeholder="What is said (found from the script, or type it)" value={row.script} disabled={Boolean(now)} onChange={(e) => set(sound, { script: e.target.value })} />
              {note && <small className={note.bad ? "warn" : ""} role="status">{note.text}</small>}
            </>}
          </div>
        );
      })}
    </div>
    <button type="button" className="main" disabled={!chosen.length || !characters.length || Boolean(now)} onClick={() => void run()} title="Listens to every ticked sound and places the mouth shapes on who speaks it; shapes already under these sounds are replaced">
      {now ? `Sound ${now.at} of ${now.of}: ${stepText(now.step)}` : `Auto Lip Sync ${chosen.length} ${chosen.length === 1 ? "Sound" : "Sounds"}`}
      {now && <i style={{ width: `${((now.at - 1 + (now.step.total ? now.step.done / now.step.total : 0)) / now.of) * 100}%` }} />}
    </button>
    {!now && Object.values(notes).some((note) => !note.bad) && <small>⌘Z takes all of it back.</small>}
  </>;
}
