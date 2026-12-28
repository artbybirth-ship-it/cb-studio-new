/**
 * Master thumbnail: the picture on a character's own card (My characters). The user picks one of its poses (a star at Import .fla, or
 * Change thumbnail on the card) or a picture of their own; without a choice it is the pose masterOf finds. Saved as character.masterThumb.
 */
import type { Html5CharacterLibraryAction, Html5CharacterLibraryCharacter } from "./html5CharacterCatalog";

/** The automatic choice, by pose name: Front, then any front view, then idle / standing, then the first pose. */
export function masterOf<T>(poses: readonly T[], nameOf: (pose: T) => string): T | undefined {
  const find = (test: (name: string) => boolean) => poses.find((pose) => test(nameOf(pose).toLowerCase()));
  return find((name) => name === "front") || find((name) => /\bfront\b/.test(name)) || find((name) => name.includes("front"))
    || find((name) => /idle|stand/.test(name)) || poses[0];
}

/** The pose a character's card shows when nothing is chosen. */
export const automaticMaster = (character: Html5CharacterLibraryCharacter): Html5CharacterLibraryAction | undefined =>
  masterOf(character.actions.filter((action) => action.thumbUrl), (action) => action.actionName) || character.actions[0];

/** The pose a character's card stands for: the chosen one while it is in the library, else the automatic one. */
export const masterPose = (character: Html5CharacterLibraryCharacter): Html5CharacterLibraryAction | undefined =>
  character.actions.find((action) => action.id === character.masterThumb?.actionId) || automaticMaster(character);
