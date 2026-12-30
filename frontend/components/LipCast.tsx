"use client";

import { castKey, namesIn, whoIs, type Cast, type Stage } from "@/lib/lipsync/speakers";
import { scriptLines } from "@/lib/lipsync/speech";

/** "Name: …" in a script: which character each name is. Found by itself where the names agree; the rest is chosen here. */
export default function LipCast({ script, stage, cast, usual, disabled, onCast }: {
  script: string; stage: Stage; cast: Cast; usual: string; disabled: boolean; onCast: (cast: Cast) => void;
}) {
  const names = namesIn(scriptLines(script)), { characters } = stage;
  if (!names.length || (names.length === 1 && characters.length < 2)) return null;
  return <div className="cb-lip-cast">
    {names.map((name) => (
      <label key={castKey(name)}><span title={name}>{name}</span>
        <select aria-label={`Who is ${name}`} value={whoIs(name, names, stage, cast, usual)} disabled={disabled} onChange={(e) => onCast({ ...cast, [castKey(name)]: e.target.value })}>
          <option value="">Not in this scene (silent)</option>
          {characters.map((one, i) => <option key={one.id} value={one.id}>{one.name}{characters.some((other, k) => k !== i && other.name === one.name) ? ` (${i + 1})` : ""}</option>)}
        </select>
      </label>
    ))}
  </div>;
}
