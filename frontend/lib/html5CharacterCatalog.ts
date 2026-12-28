import type { ColorReplacement } from "@/types";

export type Html5CharacterLibraryAction = {
  id: string;
  characterId: string;
  characterName: string;
  actionName: string;
  thumbUrl: string;
  sourceSvgName: string;
  sourceFolder: string;
  assetUrl: string;
  sourceWidth: number;
  sourceHeight: number;
  fps: number;
  durationMs: number;
  /** Its symbol's Animate timeline (layers and keyframes), when the upload included the .fla:
   *  the cb-fla-timeline index.json URL, and the symbol's published class (lib.<flaSymbol>). */
  flaTimeline?: string;
  flaSymbol?: string;
  /** The pose's saved library picture (lib/poseThumbs.ts), shown instead of a live player. kind: "auto" = frame 0 drawn by the app,
   *  "frame" = a frame picked with Auto thumbnail (drawn again at that frame when the colours change), "custom" = an image the user added.
   *  colors: the character's colour rules it was drawn with (colourKeyOf). */
  poseThumb?: PoseThumb;
  partAssets?: Record<string, {
    assetUrl: string;
    thumbUrl: string;
    renderKind?: "image" | "source-symbol";
  }>;
};

export type PoseThumb = { url: string; kind: "auto" | "frame" | "custom"; frame?: number; colors?: string };

/** The picture on a character's own card, chosen by the user: one of its poses (that pose's picture), or a picture of their own. */
export type MasterThumb = { actionId: string; url?: undefined } | { url: string; actionId?: undefined };

/** The names given to a pose's parts: by the library symbol a part sits in, then by its place there (lib/rig.ts placeKey). Without the code. */
export type RigNames = Record<string, Record<string, string>>;
export type CharacterRig = {
  /** The letters every name of this character ends in ("SR"); "" on a copy that has none yet. */
  code: string;
  /** The character's name before the code. */
  plainName: string;
  /** By pose (action id): its number, its name before the code, its parts' names, and the library symbols taken out of its Library
   *  (ones it does not use; [] when the user chose to keep them). */
  poses: Record<string, { no: number; plain: string; names: RigNames; removed?: string[] }>;
  /** Folders renamed by the code, one list for each time, as [from, to] inside the package. */
  moves?: Array<Array<[string, string]>>;
};

export type Html5CharacterLibraryCharacter = {
  id: string;
  name: string;
  sourceFolder: string;
  /** "custom" = imported by an editor user via Upload custom (shown under My characters). */
  origin?: "uploaded" | "custom";
  /** Library category tile, e.g. "Village" — from the ZIP folder above the character or the manifest. */
  category?: string;
  packageId?: string;
  /** Id of the installed package as the character-library DELETE endpoint expects it (added on GET). */
  libraryPackageId?: string;
  /** My characters only: recolour rules saved on the character itself (Find and Replace, All character library). */
  colorReplacements?: ColorReplacement[];
  /** Named by the user (a duplicate made in Find and Replace): shown exactly as typed, never cleaned. */
  userNamed?: boolean;
  /** Auto rig: the character's name code and the names given to its parts (lib/rig.ts). */
  rig?: CharacterRig;
  /** Unused library symbols left out at Import .fla: not listed in its Library (the .fla keeps them; Put back lists them again). */
  libraryRemoved?: string[];
  /** Master thumbnail; none = chosen automatically (lib/masterThumb.ts). */
  masterThumb?: MasterThumb;
  actions: Html5CharacterLibraryAction[];
};
