"use client";

import { useEffect, useRef, useState } from "react";
import { lineFor, listenTo, shapesFor, type AutoStep } from "@/lib/lipsync/auto";
import { hasMouths, lipSyncOf } from "@/lib/lipsync/known";
import type { LipSync } from "@/lib/lipsync/mouth";
import { scriptLines } from "@/lib/lipsync/speech";
import { putVoice } from "@/lib/lipsync/voice";
import type { EditorObject } from "@/types";
import { stepText } from "./AutoLipSync";

type Row = { off?: boolean; script: string; speaker: string };
type Props = {
  sounds: EditorObject[];
  /** The characters that can speak, one for each timeline row. */
  characters: EditorObject[];
  /** The window's character: speaks where nothing else is chosen. */
  usual: string;
  fps: number;
  duration: number;
  /** The placed poses on a character's timeline row. */
  rowOf: (id: string) => EditorObject[];
  onPatchMany: (patches: Record<string, Partial<EditorObject>>) => void;
};

/** Auto Lip Sync for every sound of the scene in one go; one script pasted for all, each sound finds its own line. */
export default function AutoLines(props: Props) {
  const { sounds, characters, usual, fps, duration } = props;
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [script, setScript] = useState("");
  const [now, setNow] = useState<{ id: string; at: number; of: number; step: AutoStep } | null>(null);
  const [notes, setNotes] = useState<Record<string, { text: string; bad?: boolean }>>({});
  const alive = useRef(true), latest = useRef(props);
  latest.current = props;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const speakerOf = (id: string | undefined) => { const row = id ? props.rowOf(id) : []; return characters.find((one) => row.some((member) => member.id === one.id))?.id || ""; };
  const rowOf = (sound: EditorObject): Row => rows[sound.id] || { script: sound.audioScript || "", speaker: speakerOf(sound.audioSpeaker) || speakerOf(usual) || characters[0]?.id || "" };
  const set = (sound: EditorObject, patch: Partial<Row>) => setRows((all) => ({ ...all, [sound.id]: { ...rowOf(sound), ...all[sound.id], ...patch } }));
  const chosen = sounds.filter((sound) => !rowOf(sound).off);

  const run = async () => {
    setNotes({});
    const lines = scriptLines(script), said: typeof notes = {}, patches: Record<string, Partial<EditorObject>> = {}, lips = new Map<string, LipSync>();
    // Fresh every time: the scene may have been changed while the sounds were listened to.
    const made: Array<{ sound: EditorObject; row: Row; voice: Awaited<ReturnType<typeof shapesFor>> }> = [];
    for (const [i, sound] of chosen.entries()) {
      const row = { ...rowOf(sound) };
      try {
        const listened = await listenTo({ sound, fps, duration, onStep: (step) => { if (alive.current) setNow({ id: sound.id, at: i + 1, of: chosen.length, step }); } });
        if (!alive.current) return;
        const found = lines.length ? await lineFor(listened, lines) : null;
        if (found) {
          row.script = lines.slice(found.from, found.to).map((one) => one.text).join("\n");
          const who = lines[found.from].who.toLowerCase(), first = (text: string) => text.trim().toLowerCase().split(/\s+/)[0];
          const named = who && characters.find((one) => one.name.toLowerCase() === who || first(one.name) === first(who));
          if (named) row.speaker = named.id;
        }
        const speaker = latest.current.rowOf(row.speaker).find((one) => one.id === row.speaker);
        const lip = speaker && await lipSyncOf(speaker);
        if (!lip || !hasMouths(lip)) { said[sound.id] = { text: speaker ? `Match ${speaker.name}'s mouth shapes first, in Mouth Shapes.` : "Choose who speaks.", bad: true }; set(sound, row); continue; }
        const voice = await shapesFor({ sound, listened, script: row.script, fps, own: lip.own || [] });
        made.push({ sound, row, voice });
        said[sound.id] = row.script.trim() && !voice.byScript ? { text: "This line does not match the sound, so I went by the sound alone.", bad: true }
          : lines.length && !found && !row.script.trim() ? { text: "No line of the script matches, so I went by the sound alone.", bad: true }
            : { text: `Done: frames ${voice.start + 1} to ${voice.start + voice.frames.length}.` };
        set(sound, row);
      } catch (error) { said[sound.id] = { text: error instanceof Error ? error.message : "Auto Lip Sync did not work.", bad: true }; }
      if (!alive.current) return;
      setNotes({ ...said });
    }
    for (const { sound, row, voice } of made) {
      patches[sound.id] = { audioScript: row.script.trim(), audioSpeaker: row.speaker };
      for (const pose of latest.current.rowOf(row.speaker)) lips.set(pose.id, putVoice(lips.get(pose.id) || await lipSyncOf(pose), voice, fps));
    }
    if (!alive.current) return;
    for (const [id, lipSync] of lips) patches[id] = { ...patches[id], lipSync };
    if (made.length) latest.current.onPatchMany(patches);
    setNotes(said);
    setNow(null);
  };

  return <>
    <textarea rows={3} value={script} disabled={Boolean(now)} aria-label="Whole script" onChange={(e) => setScript(e.target.value)}
      placeholder={"Paste the whole script here, each line on its own. Every sound finds its own line.\nDhruv: … at the start of a line also chooses who speaks."} />
    <div className="cb-lip-lines">
      {sounds.map((sound) => {
        const row = rowOf(sound), note = notes[sound.id], start = Math.round(Number(sound.startTime || 0) * fps) + 1;
        return (
          <div key={sound.id} className={row.off ? "off" : now?.id === sound.id ? "now" : ""}>
            <label><input type="checkbox" checked={!row.off} disabled={Boolean(now)} onChange={(e) => set(sound, { off: !e.target.checked })} /><b title={sound.name}>{sound.name}</b><em>frame {start}</em></label>
            {!row.off && <>
              <select aria-label={`Who speaks ${sound.name}`} value={row.speaker} disabled={Boolean(now)} onChange={(e) => set(sound, { speaker: e.target.value })}>
                {characters.map((one, i) => <option key={one.id} value={one.id}>{one.name}{characters.some((other, k) => k !== i && other.name === one.name) ? ` (${i + 1})` : ""}</option>)}
              </select>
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
