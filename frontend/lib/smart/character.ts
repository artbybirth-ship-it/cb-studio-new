/** A character's setup, filled in: what is saved, with a guess for every pose not yet looked at (lib/smart/setup). */
import type { Html5CharacterLibraryCharacter } from "@/lib/html5CharacterCatalog";
import { poseInk, type Ink } from "./measure";
import { guessPoses, type CharacterSetup } from "./setup";

export type FilledCharacter = { setup: CharacterSetup; inks: Record<string, Ink | null> };

export async function fillCharacter(character: Html5CharacterLibraryCharacter, saved: CharacterSetup | undefined): Promise<FilledCharacter> {
  const inks: Record<string, Ink | null> = {};
  // One after another: each draws on the same canvases.
  for (const action of character.actions) inks[action.id] = await poseInk(action.assetUrl);
  const guesses = guessPoses(character.actions.map((action) => {
    const ink = inks[action.id];
    return { id: action.id, name: action.actionName, units: ink ? ((ink.y1 - ink.y0) * action.sourceHeight) / ink.s : null };
  }));
  return {
    setup: { name: character.name, height: saved?.height ?? 100, flip: saved?.flip ?? true, poses: { ...guesses, ...saved?.poses } },
    inks,
  };
}
