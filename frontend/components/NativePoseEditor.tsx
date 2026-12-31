"use client";

/**
 * Native pose editor (Phase 1): edits an imported .fla's pose directly, with no Animate player in
 * between. The stage is lib/native/render.ts, the timeline shows the symbol's own layers and
 * keyframes, and every command (F5 Insert Frame, F6 Insert Keyframe, F7 Blank Keyframe, Shift+F6
 * Clear Keyframe, Shift+F5 Remove Frames, dragging a part) is one function in lib/native/ops.ts
 * over the layer, so it behaves the same on any layer of any symbol. Undo/redo keep the previous
 * timelines. Save writes the edited timelines (lib/native/store.ts). Not wired into the scene
 * editor yet; opened from /native-lab.
 */
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { faceAt, talkAt } from "../lib/lipsync/mouth";
import { moodBrows, type Swapped } from "../lib/native/mood";
import { talkPartsOf, type TalkParts } from "../lib/native/talk";
import { PoseSoundContext, poseShift } from "./PoseSound";
import { BOX_H, BOX_W, colourAtPoint, paletteOf, relativesOf, type Fit } from "../lib/native/character";
import type { Brush, Cmd, Ease, Fill, FlaDocument, FlaElement, Keyframe, Layer, LibrarySymbol, Matrix, Path, ShapeElement, Stroke, Timeline } from "../lib/fla/xfl";
import { styleColour, type NativeRenderer } from "../lib/native/render";
import { blankKeyframes, clearKeyframe, commit, copyFrames, moveFrames, reverseFrames, synchronizeSymbols, setTween, cutFrames, deleteLayers, duplicateLayers, pasteFrames, type FrameClip, history, insertBlankKeyframe, insertLayer, renameLayer, setLayerLocked, insertFrames, insertKeyframe, moveKeyframe, redo, removeFrames, resolveElements, setEase, setElement, setKeyElements, setLayerOff, setMatrix, swapSymbol, swapSymbolFit, setSwapLinked, levelLinked, fileLayerOf, carryLinkedMoves, undo, type History } from "../lib/native/ops";
import { addAnchor, bendEdge, convertAnchor, curvedAt, pullAnchor, deleteAnchors, edgeAt, moveAnchors, movePoint, samePoint, shapeOutlines, shapePoints, type EdgeRef, type PointRef, type Pt } from "../lib/native/points";
import { innerFrame, layerStateAt } from "../lib/native/evaluate";
import { applyEdits, editsOf, libraryStateOf, parseEdits, serializeEdits, type NativeEdits } from "../lib/native/store";
import { deleteLibraryItems, duplicateLibraryItems, folderOf, leafOf, libraryFolders, libraryItems, libraryUses, lockLibraryItems, newLibraryItem, renameLibraryItems, setLibraryFolders } from "../lib/native/libraryOps";
import { IDENTITY, addPicture, brushesOfElements, importElements, importedOf, invert, mul, poseScale, registerLibrary } from "../lib/native/library";
import { copyClip, readClip } from "../lib/native/clipboard";
import { loadNativeDoc } from "../lib/native/loadDoc";
import { EaseControl } from "./Timeline";
import { PoseLibraryPictures, type FlaFrame, type FrameOp } from "./poseTimelineParts";
import PoseTimeline from "./PoseTimeline";
import { arrangeNative, arrangedPositions, arrangementOf, asTheFileHasThem, fileArrangement, flaSymbolOf } from "../lib/native/timelineView";
import PartMenu, { type PartAction } from "./PartMenu";
import { arrangeSymbolLayers, groupLayers, ungroupLayer } from "../lib/symbolLayers";
import { useEscClose } from "../lib/escClose";
import type { SymbolLayerEdit } from "../types";
import { createjsValuesOf, withCreatejsValues } from "../lib/native/legacy";
import { fileAnchors, type Anchor } from "../lib/symbolKeys";
import { autoNameAt, autoNames, layerKey } from "../lib/native/names";
import type { MediaLibraryItem } from "../lib/mediaLibrary";
import { pivotOf, propsOf, withProps, type PartProps } from "../lib/native/props";
import { lockOrHide, released, unlockOrShowAll, type LockKind } from "../lib/native/lockHide";
import { apply as applyM, boxAround, cornersOf, handleTransform, invert as invertM, mul as mulM, HANDLE_AT, type Box, type Handle } from "../lib/native/handles";
import { scrubProps, SCRUB_END, SCRUB_START } from "../lib/scrub";
import { AI_BLUE } from "../lib/drawCursors";
import { BOX_BLUE, BOX_ROTATE_ZONE, BOX_SKEW_STRIP, BOX_SQUARE, PIVOT_GRAB, ROTATE_CURSOR, hairline, pivotRingStyle, resizeCursorAt, skewCursorAlong } from "../lib/boxLook";
import PenOverlay, { type PenMode, type ShapeBox, type ShapeDrag } from "./PenOverlay";
import { NativePreview, SymbolPropertiesDialog, type NativeLibrary } from "./LibraryPanel";
import { breakApart, convertToSymbol } from "../lib/native/symbolize";
import DirectOverlay, { directCopyNow, pickAllPointsOf, pickPointAt } from "./DirectOverlay";
import { loopNext, loopSpan, headSpan, useTimelineHead } from "./TimelineHead";
import { CURSORS } from "../lib/drawCursors";
import { canvasAt, ghostsBetween, laySkin, laySkinsOver, type OnionGhost } from "../lib/scene/onion";
import { onPoseChange, onPoseStroke, showPoseNumbers, type PoseNumbers, type PoseStrokeChange } from "@/lib/poseNumbers";
import { PLAIN_DRAWING, showPickedSymbols } from "@/lib/pickedSymbols";
import { symbolPlayer } from "@/lib/native/symbolPlayer";
import { reflectMatrix } from "@/lib/reflect";
import { DROP_STEP, filesOver, pixelPicture } from "@/lib/pictureFiles";
import type { OverlayInput } from "@/lib/drawCursors";
import type { DrawAnchor, DrawPath, EditorObject } from "../types";
import { cmdsOfDrawPath, drawPathOf, invertMatrix, shapeFromDrawing } from "../lib/native/drawShape";
import { addFill, endOf, fillAt, fillRegion, lineAt, lineColour, nearestOnLine, spotOf as nearestSpot } from "../lib/native/bucket";
import { cutFill, cutStroke, divideFill, sameOutline, spotsAlong, type CutShape, type PathRef } from "../lib/native/cutShape";
import { eraseShape } from "../lib/native/eraseShape";
import { eraserTrail, type EraseMode, type EraserTrail } from "../lib/eraser";
import { eraserDrag } from "./EraserCursor";
import { classOf, hexOf, parseColour } from "../lib/native/colour";
import { enclosedRegion } from "../lib/fillRegion";
import { hitSegment, deleteAnchorsSplit, pathD, shiftAnchor, hitAnchor, deleteAnchor, insertAnchor, convertAnchor as convertDrawAnchor, snapMove45 } from "../lib/drawing";
import RigOverlay, { type RigScan, type RigTag, type RigWalk } from "./RigOverlay";
import { applyFix, cannotMoveUp, fixDocument, fixesOf, settleFixes, unfixDocument, withoutFixes, type PartFix } from "../lib/native/fixes";
import { forgetKeptDoc } from "../lib/native/loadDoc";
import { knowWords } from "../lib/spell";
import { loadMemory, onMemory, rememberNames, type NameRecord } from "../lib/memory";
import { bitsFrom, closeName, encodeBits, namesFor, type PartLook } from "../lib/nameMemory";
import { autoNamePose, centredIn, matchInner, microCount, nameFromFile, namesOfPose, placeKey, sideless, oppositeName, pairsOf, partsAt, partsLeft, usedByPose, wrappedOf, withEnding, withName, withoutEnding, wrongSides, type PartBox } from "../lib/rig";
import type { RigNames } from "../lib/html5CharacterCatalog";
import SwapPanel, { SwapIcon, matchColoursTicked, type SwapChoices, type SwapPanelCard } from "./SwapPanel";
import { alignsByChin, containerOf, findCharacterSwaps, findSwaps, fitMatrix, ownBoxCached, partNameOf, partWords, partsInside, relativeSize, signatureOf, sizeOf, warmSwaps, type SwapCard, type SwapContext, type SwapWanted } from "../lib/swapParts";
import { ARM_ROLES, armTransform, findArmMovements, findArms, findArmSwaps, findOtherArms, armReach, isBackView, layersOf, markArms, markedArms, movementOf, armPartsAt, refitAll, shoulderTop, swapArmParts, wantCount, wantKey, wantName, wantedRoles, type ArmCard, type ArmMovement, type ArmPart, type ArmWant, type PoseArms, type Side } from "../lib/armSwap";
import { armColourMatch, colourMatch, painterOf, recolouredBrush, recolouredCopies, shortHash } from "../lib/swapColours";

/** Auto rig (lib/rig): the names of the open pose's parts. */
export type NativeRig = {
  /** Rigging mode is on. */
  on: boolean;
  names: RigNames;
  /** What every part's name ends with ("01SR"); "" while the character has no name code. */
  ending: string;
  /** The character, with its code ("Sardar SR"). */
  title: string;
  onNames: (names: RigNames) => void;
  /** The names given in the character's other poses (Auto name learns from them). */
  learned?: RigNames[];
  /** Saves the character's fixes (Move up, lib/native/fixes) next to its .fla `flaUrl`; answers a message when it can't. */
  onFixes?: (flaUrl: string, fixes: PartFix[]) => Promise<string | null>;
  /** Right-click › Auto rig. */
  onStart: () => void;
  /** Change the name code. */
  onTitle: () => void;
  onExit: () => void;
  /** The character's other poses: Previous / Next, and Scan library (RigOverlay). */
  walk?: Omit<RigWalk, "left"> | null;
  scan?: RigScan | null;
};

/** Auto rig: parts already asked about being on the wrong side (once while the app is open; the blue Auto rig button asks again). */
const wrongSideAsked = new Set<string>();

const CELL = 12;
const ROW = 24;
type Working = ReadonlyMap<string, Timeline>;
type Pose = { item: string; name: string };
type Sel = { layer: number; el: number };
type FarSel = Sel & { at: number };
type Drag = { kind: "pull"; layer: number; el: number; shape: ShapeElement; at: Pt; start: [number, number]; preview?: Map<number, Layer> } | { kind: "part"; start: [number, number]; held: Array<Sel & { m: Matrix }>; far?: FarSel[]; preview?: Map<number, Layer>; copies?: Sel[] } | { kind: "point"; layer: number; el: number; ref: PointRef; preview?: Map<number, Layer> } | { kind: "anchors"; layer: number; el: number; from: Pt[]; start: [number, number]; to?: Pt[]; preview?: Map<number, Layer> } | { kind: "bend"; layer: number; el: number; shape: ShapeElement; edge: EdgeRef; t: number; preview?: Map<number, Layer> } | { kind: "box"; from: [number, number]; to: [number, number]; points?: { add: boolean; onShape: boolean } } | { kind: "key"; layer: number; from: number; start: number; to: number; copy: boolean; toLayer: number; d: number }
  | { kind: "handle"; handle: Handle; frame: Matrix; box: Box; pivot: [number, number]; start: [number, number]; held: Array<Sel & { m: Matrix }>; preview?: Map<number, Layer> }
  | { kind: "pivot"; layer: number; el: number; m: Matrix; preview?: Map<number, Layer> }
  | { kind: "groupPivot"; key: string }
  /** Rotate / Scale / Reflect tool press, before it is known to be a click (sets the transformation point) or a drag (turns or scales). */
  | { kind: "toolPress"; tool: "rotate" | "scale" | "reflect"; start: [number, number]; level: Pt; alt: boolean; shift: boolean };

/** Screen pixels a press must move before it drags what it picked (a click that wobbles a little moves nothing). */
const DRAG_START = 4;
/** Frames copied in the timeline (Copy / Cut Frames): one clip per layer, top first, kept while the editor moves between symbols. */
let frameClipboard: { clips: Array<{ offset: number; clip: FrameClip }>; from: number; layer: number; symbol: string } | null = null;
const lengthOf = (layers: Layer[]) => Math.max(1, ...layers.flatMap((l) => l.frames.map((k) => k.i + k.d)));
/** How far the playhead goes: a layer that holds nothing at all (no drawing, part or sound on any of its frames) does not count, as it
 *  looks like no frames. Only such layers: the pose's own length. */
const playLengthOf = (timeline: { length: number; layers: Layer[] } | null | undefined) => {
  if (!timeline) return 1;
  const filled = timeline.layers.filter((l) => l.frames.some((k) => k.elements.length > 0 || k.sound));
  return filled.length ? Math.min(timeline.length, lengthOf(filled)) : timeline.length;
};
const short = (name: string) => name.split("/").pop() || name;
/** A layer that plays a sound (Animate's audio layer): it holds only sound, never a drawing, a part or a character. */
const holdsSound = (layer: Layer | undefined) => Boolean(layer?.frames.some((k) => k.sound));
/** Copied frames that hold something to see (drawings, parts): they can't go onto an audio layer. */
const clipHasArt = (clip: FrameClip) => clip.frames.some((k) => k.elements.length > 0);
const SOUND_ONLY = "The Audio layer holds only sound";
/** A library name as people read it: Animate files can keep characters such as "<" as codes ("&#060Path&#062 copy 2" is "<Path> copy 2"). */
const readable = (name: string) => short(name).replace(/&#0*(\d+);?/g, (_, code: string) => String.fromCharCode(Number(code))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/**
 * A tween's ease as the Ease box shows it (the same box as the scene timeline and the old pose timeline): −100 ease in … 100 ease out.
 * The .fla stores the opposite sign (intensity −100 = ends slowly = ease out 100). A custom curve or a named ease has no number: null.
 */
const easeNumber = (ease: Ease | undefined): number | null => (!ease ? 0 : ease.custom?.length || (ease.method && ease.method !== "none") ? null : -(ease.intensity || 0));
const easeOfNumber = (value: number): Ease => ({ intensity: -value });
const easeWords = (ease: Ease | undefined) => {
  const value = easeNumber(ease);
  return value == null ? "custom ease" : value < 0 ? `ease in ${-value}` : value > 0 ? `ease out ${value}` : "no easing";
};
const sameEase = (a: Ease | undefined, b: Ease | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** The tween the frame `at` of `layer` is in (its starting keyframe), when that keyframe tweens into the next one. */
const tweenAt = (layer: Layer | undefined, at: number): Keyframe | null => {
  const state = layer && layerStateAt(layer, at);
  if (!state || !state.key.tween || state.key.tween === "motion object" || !state.next || state.next.i !== state.key.i + state.key.d) return null;
  return state.key;
};
/** A number box of the Properties: drag left / right to change it (lib/scrub.ts, like every number box), or click and type. */
function PropField({ id, label, unit, value, decimals, min, max, onChange }: { id: string; label: string; unit?: string; value: number; decimals: number; min?: number; max?: number; onChange: (value: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const round = (v: number) => Math.round(v * 10 ** decimals) / 10 ** decimals;
  const commitTyped = () => {
    const next = parseFloat(String(text ?? "").replace(",", ".").replace(/[^\d.+-]/g, ""));
    setText(null);
    if (Number.isFinite(next) && Math.abs(next - round(value)) > 1e-9) onChange(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, next)));
  };
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 3, marginRight: 8 }} title={`${label}: drag left or right to change, or click and type`}>
      <span style={{ color: "#555" }}>{label}</span>
      <input data-testid={`native-prop-${id}`} type="text" inputMode="decimal" aria-label={label} value={text ?? `${round(value)}`}
        style={{ width: 54, font: "12px system-ui", padding: "1px 3px", cursor: "ew-resize" }}
        {...scrubProps({ value: round(value), onChange, min, max, decimals, step: 1 })}
        onFocus={(e) => { setText(String(round(value))); e.target.select(); }}
        onChange={(e) => setText(e.target.value)} onBlur={commitTyped}
        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === "Escape") { setText(null); e.currentTarget.blur(); } }} />
      {unit && <span style={{ color: "#777" }}>{unit}</span>}
    </label>
  );
}
/** How strongly the rest of the pose shows around a part being edited (Animate dims it the same way). */
const DIMMED = 0.35;
/**
 * One level around a part being edited (the instance of `item` at index `el` of layer `layer`), with only what lies on one `side` of that part:
 * the layers on the other side are switched off (layer 0 is the top; masks stay, so what they mask is still masked) and, in the part's own
 * layer, so are the instances on the other side. The part itself stays when it is a level on the way to the open one (`keep`: it holds things
 * on both sides), else it is left out (it is drawn in full on its own).
 */
const sideOfPart = (timeline: Timeline, layer: number, el: number, item: string, keep: boolean, side: "below" | "above"): Timeline => ({
  ...timeline,
  layers: timeline.layers.map((l, i) => {
    if (i === layer) {
      return { ...l, frames: l.frames.map((k) => ({ ...k, elements: k.elements.map((e, j) => {
        if (e.k !== "instance") return e;
        if (j === el && e.item === item) return keep ? e : { ...e, alpha: 0 };
        return (side === "below" ? j > el : j < el) ? { ...e, alpha: 0 } : e;
      }) })) };
    }
    const otherSide = side === "below" ? i < layer : i > layer;
    return otherSide && l.type !== "mask" && l.type !== "folder" ? { ...l, off: true } : l;
  }),
});

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);

/** Where a drawing's ink lies, in the units `draw` draws in (found on a big scratch canvas at half size); null when nothing is drawn. */
/**
 * The ink's box of what `draw` draws, in its own units. Looked for within ±1400 units of the origin, or, given `around` (where the ink
 * roughly is: a drawn shape's points), in that area wherever it lies (a shape inside a symbol can sit far from the origin).
 */
function inkBox(draw: (ctx: OffscreenCanvasRenderingContext2D) => void, around?: { x0: number; y0: number; x1: number; y1: number } | null): { x: number; y: number; w: number; h: number } | null {
  const SIZE = 1400;
  let S = 0.5, cx = 0, cy = 0;
  if (around && Number.isFinite(around.x0) && Number.isFinite(around.y1)) {
    const pad = Math.max(20, 0.1 * Math.max(around.x1 - around.x0, around.y1 - around.y0));
    S = Math.min(4, (SIZE * 0.9) / Math.max(1, around.x1 - around.x0 + 2 * pad, around.y1 - around.y0 + 2 * pad));
    cx = (around.x0 + around.x1) / 2; cy = (around.y0 + around.y1) / 2;
  }
  const scratch = new OffscreenCanvas(SIZE, SIZE), ctx = scratch.getContext("2d", { willReadFrequently: true })!;
  ctx.setTransform(S, 0, 0, S, SIZE / 2 - cx * S, SIZE / 2 - cy * S);
  draw(ctx);
  const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
  let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
  for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (data[(y * SIZE + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: (x0 - SIZE / 2) / S + cx, y: (y0 - SIZE / 2) / S + cy, w: (x1 - x0) / S, h: (y1 - y0) / S };
}
/** Where a drawn shape's points lie (anchors and curve controls: the outline lies within), in its own units. */
function pointsBounds(el: ShapeElement): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const path of shapeOutlines(el)) for (const cmd of path) for (let k = 1; k + 1 < cmd.length; k += 2) {
    const x = cmd[k] as number, y = cmd[k + 1] as number;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 >= x0 ? { x0, y0, x1, y1 } : null;
}

/** The colour tools' view of the open level (what the Animate player's colour finder answers), for the scene editor's dropper and the like. */
export type NativeColourFrame = { getBoundingClientRect: () => DOMRect; contentWindow: { cbColorAt: (x: number, y: number, scope: string) => unknown; cbColorPalette: (scope: string) => unknown; cbColorRelatives: (hex: string, scope: string) => unknown } };

/**
 * In place: one of the scene's drawing tools is on (Pen, Pencil, Brush, Circle, Rectangle or Open Select = Direct Selection). It draws into
 * the picked layer's keyframe as an Animate shape, and Direct Selection edits the open level's drawn shapes, as on the scene.
 */
export type NativeDrawTool = {
  mode: PenMode;
  penStyle: { strokeColor: string; strokeWidth: number; smooth?: number; fillColor?: string; brush?: boolean; pencil?: import("@/lib/pencilOptions").PencilReach };
  shapePaths?: (box: ShapeBox) => DrawPath[];
  /** How a Shapes-tool drag makes its box (Line, Polygon, Star have their own). */
  shapeDrag?: ShapeDrag;
  /** The finished drawing as the scene makes it (the panels' stroke, brush and colours), in the open level's units. */
  build: (input: { anchors: DrawAnchor[]; closed: boolean } | { box: ShapeBox }) => EditorObject | null;
  onMode: (mode: PenMode) => void;
};

/**
 * A drawn shape's outline as Direct Selection sees it: `nshape:<layer>:<element>:<f|s>:<style>:<path>` on the open level, or
 * `nsub:<part>:<layer>:<element>:<f|s>:<style>:<path>` inside a part (Illustrator's Direct Selection reaches through groups; `part`
 * indexes the open level's DeepPart list: which symbol, at which of its frames, placed by which matrix).
 */
type ShapeRef = { ctx: number; layer: number; el: number; kind: "f" | "s"; style: number; path: number };
const shapeRefOf = (id: string): ShapeRef | null => {
  const bits = id.split(":");
  const tag = bits[0];
  const rest = tag === "nsub" ? bits.slice(2) : bits.slice(1);
  if (tag !== "nshape" && tag !== "nsub") return null;
  const [layer, el, kind, style, path] = rest;
  return { ctx: tag === "nsub" ? Number(bits[1]) : -1, layer: Number(layer), el: Number(el), kind: kind === "s" ? "s" : "f", style: Number(style), path: Number(path) };
};
/** A part reached by Direct Selection: its symbol, the frame of it on screen, and its symbol space -> the open level's space. */
type DeepPart = { item: string; frame: number; m: Matrix; /** The layer and element on the open level it is inside (itself, or a part holding it). */ top: { layer: number; el: number } };
/** A drawn shape Direct Selection can reach, top first: its part (-1 = the open level), layer, element, and element space -> level space. */
type DeepShape = {
  ctx: number; layer: number; el: number; m: Matrix; shape: ShapeElement; prefix: string;
  /** The masks it shows through (their fills, in level space); and whether it is itself on a mask layer, which is not painted. */
  clips: MaskClip[]; mask: boolean;
};
type MaskClip = { fills: DrawPath[]; path?: Path2D };
/** An Animate outline as SVG path data (for Path2D). */
const cmdsD = (cmds: Cmd[]) => cmds.map((c) => `${c[0]}${c.slice(1).join(" ")}`).join("");
/** How solid a fill is, at its most solid (0 = not seen). */
const solidity = (fill: Fill) => (fill.t === "solid" ? fill.alpha : Math.max(0, ...fill.stops.map((stop) => stop[2])));
const NEAR_PT = 1e-3;
/** What the Scale, Rotate and Reflect dialogs do to the picked parts: `preview` shows a change (null: none), `apply` keeps it (one undo step). Rotate turns clockwise on the screen; Reflect's axis is Illustrator's (lib/reflect). */
export type NativeTransform = {
  preview: (change: NativeChange | null) => void; apply: (change: NativeChange) => void;
  /** How many drawn shapes (not symbols) are picked: the Colour Dropper puts the colour clicked on them (Illustrator). */
  shapes?: () => number;
  /** The picked drawn shapes' fill, or their line, become this colour (one undo step). False when none is picked. */
  paintShapes?: (hex: string, which: "fill" | "stroke") => boolean;
  /** The Colour Dropper onto the picked drawn shapes: a fill and a stroke at once (either may be left out), one undo step. */
  paintShapesLook?: (fill: string | null, stroke: string | null) => boolean;
};
/**
 * A scene tool working inside the open pose. Rotate (R), Scale (S), Reflect (O) as in Illustrator: a click sets the transformation point
 * (Option+click: and opens the tool's dialog), a drag turns or scales about it. "bucket": the Paint Bucket (K). "cut": the Scissors (C).
 * "erase": the Eraser (E).
 */
export type NativeStageTool =
  /** `linked`: the chain between W and H is on: the Scale tool keeps the shape (Shift always does). */
  | { kind: "rotate" | "scale" | "reflect"; linked?: boolean; onDialog?: () => void }
  | { kind: "bucket"; fill: string; stroke: string; within: "symbol" | "selection";
      /** Paint Bucket options: All (a fill clicked takes the Fill colour, a line the Stroke colour), only fills, or only lines. */
      works?: "all" | "fill" | "stroke";
      /** "Fill in current selection" on a part inside the open level: the character's colour rule for that use of it (lib/native/colour). */
      onRule?: (rule: { from: string; to: string; target: "fill" | "stroke"; scope: string }) => void }
  | { kind: "cut" }
  /** The Eraser (E): what it takes, and its width on the screen now. */
  | { kind: "erase"; mode: EraseMode; size: () => number };
export type NativeChange = { kind: "rotate"; angle: number } | { kind: "reflect"; angle: number } | { kind: "scale"; fx: number; fy: number };

export default function NativePoseEditor({ doc, renderer, poses, initialEdits, onChange, flaUrl, uploadPicture, acceptPictures, pictureSize, embedded, crumbs, onStepOut, transformRef, colourPick: colourPickGiven, onColourFrame, onScope, pointTool, onPointTool, onNotice, redrawKey, note: outsideNote, sceneHistory, placement, onViewZoom, onViewZoomRect, onViewZoomStep, onViewPan, zoomTool, playToggle, drawTool: drawToolGiven = null, onLibrary, libraryRemoved, enginePaint = null, rig = null, swap = null, startAt, stageTool = null, onItemsRenamed, onPoseLonger }: {
  /** In place: Auto rig, for a character that can have it. */
  rig?: NativeRig | null;
  /** In place: Swap (lib/swapParts): the character, its pose and the other characters, for the Swap button beside a picked part. */
  swap?: SwapContext | null;
  /**
   * In place: how far into the pose the scene is at its playhead (source ms, lib/partKeyframes resolveSourceSeekMs) and whether the pose
   * loops there. The pose opens on the frame the scene shows (Animate's Edit in Place), not on frame 1.
   */
  startAt?: { seekMs: number; loop: boolean };
  /** In place, with the scene engine on (Stage C4d-3): the pose is painted by the scene's engine, in the character's place in the scene's
   *  stack, through the painter registered here; this editor's own canvas keeps only the marks (points, the box being dragged). */
  enginePaint?: { register: (paint: ((ctx: CanvasRenderingContext2D, boxToCanvas: DOMMatrix) => void) | null) => void; redraw: () => void } | null;
  doc: FlaDocument; renderer: NativeRenderer; poses: Pose[];
  /** Where this character's .fla came from: lets a copied part be found again after a reload. */
  flaUrl?: string;
  /** Edits saved earlier, replayed on open. */
  initialEdits?: NativeEdits | null;
  /** Called with the edits as they now are after every change (not on open). */
  onChange?: (edits: NativeEdits) => void;
  /** Stores a picture file from the computer with the project and answers its address (the scene editor); without it the picture's bytes are kept in the edits. */
  uploadPicture?: (file: File) => Promise<string>;
  /** The picture files that may come in (says which can't, asks about very large ones). */
  acceptPictures?: (files: Iterable<File>) => Promise<File[]>;
  /** How big a picture of this size is dropped: screen (CSS) pixels per picture pixel, as on the scene's canvas; null when not known. */
  pictureSize?: (width: number, height: number) => number | null;
  /** In place in the scene editor (Phase 6): the stage goes into `stage` (the canvas area), the toolbar and timeline into `timeline`. */
  embedded?: { stage: HTMLElement; timeline: HTMLElement } | null;
  /** In place: the names before the open pose (scene, character); a click on one, a double-click on empty stage at the pose's own level, steps out. */
  crumbs?: string[];
  onStepOut?: () => void;
  /** In place: the scene's Scale and Rotate dialogs work on the picked parts through this. */
  transformRef?: React.MutableRefObject<NativeTransform | null>;
  /** A colour tool is waiting for a click (dropper, Light/Dark, a colour box): stage clicks go to it instead of picking parts. */
  colourPick?: ((clientX: number, clientY: number, keys: { altKey: boolean; shiftKey: boolean }) => void) | null;
  /** Told the colour tools' view of the open level (null when it goes). */
  onColourFrame?: (frame: NativeColourFrame | null) => void;
  /** Told the colour scope of the picked parts ("@<class>/<names>", what the colour tools then work on), or null for the whole character. */
  onScope?: (scope: string | null) => void;
  /** In place: point editing follows the scene's Direct select tool (A on the tool rail; V turns it off). */
  pointTool?: boolean;
  /** Told when point editing is turned on or off here (A, or the button), so the scene's tool rail follows. */
  onPointTool?: (on: boolean) => void;
  /** In place: messages go to the scene editor's notice (the timeline panel has no line of its own for them). */
  onNotice?: (text: string) => void;
  /** Draw again when this changes (the character's colour rules changed). */
  redrawKey?: string;
  /** A message from outside (older edits converted…), shown with the editor's own notes. */
  note?: string;
  /**
   * In place: the scene's one Undo / Redo is used (each change here is one step of it, through onChange). After each, `turn` changes and the
   * timelines are taken again from `edits`, the character's edits as the scene now has them.
   */
  sceneHistory?: { turn: number; edits?: NativeEdits | null; undo: () => void; redo: () => void };
  /** In place (Animate's Edit in Place): the placed character's box on the scene and where the pose sits in it. The pose is drawn there, so
   *  the scene's canvas, its size and the rest of the scene show around it, and the scene's zoom and pan move it. */
  placement?: () => { box: HTMLElement; fit: Fit } | null;
  /** In place: the wheel / a pinch and the Zoom tool's click over the stage zoom the scene's canvas about that screen point. */
  onViewZoom?: (factor: number, clientX: number, clientY: number) => void;
  /** In place: a Zoom tool drag over the stage — this screen rectangle (client px) fills the scene's window. */
  onViewZoomRect?: (x0: number, y0: number, x1: number, y1: number) => void;
  /** In place: a Zoom tool click — the scene's next zoom level in (or out, ⌥), centred on that screen point. */
  onViewZoomStep?: (out: boolean, clientX: number, clientY: number) => void;
  /** In place: Space-drag or the middle button over the stage moves the scene's canvas (screen pixels). */
  onViewPan?: (dx: number, dy: number) => void;
  /** In place: the scene's Zoom tool is on (a click zooms in there, ⌥-click zooms out). */
  zoomTool?: boolean;
  /** In place: a scene drawing tool is on (see NativeDrawTool). */
  drawTool?: NativeDrawTool | null;
  /** In place: the scene's Rotate, Scale, Reflect, Paint Bucket or Scissors tool is on (see NativeStageTool). */
  stageTool?: NativeStageTool | null;
  /** Library items renamed or moved in the pose's Library (with their export classes), for the character's colour rules. */
  onItemsRenamed?: (renames: Array<{ fromItem: string; toItem: string; fromClass: string; toClass: string }>) => void;
  /** In place: the scene's Library panel (⌘L) shows this character's own symbols (null when the editor goes). */
  /** Unused symbols left out of the character's Library at Import .fla. */
  libraryRemoved?: { names: string[]; onPutBack: () => void };
  onLibrary?: (library: NativeLibrary | null) => void;
  /** In place: changes when a tap of Space in the scene editor plays or pauses the pose (as the timeline's play button does). */
  playToggle?: number;
  /** In place: an arm swap made the pose `frames` longer (said just before the change itself). */
  onPoseLonger?: (frames: number) => void;
}) {
  // In rigging mode a click on the stage picks the part to name: no drawing or colour tool.
  const rigging = Boolean(embedded && rig?.on && rig.ending);
  const drawTool = rigging ? null : drawToolGiven, colourPick = rigging ? null : colourPickGiven;
  const transformTool = !rigging && !drawToolGiven && (stageTool?.kind === "rotate" || stageTool?.kind === "scale" || stageTool?.kind === "reflect") ? stageTool.kind : null;
  /** Bumped by an Option+click of Rotate / Scale / Reflect: the tool's dialog opens once the new transformation point is in place. */
  const [dialogAfterPivot, setDialogAfterPivot] = useState(0);
  const [hist, setHist] = useState<History<Working>>(() => {
    const map = new Map<string, Timeline>();
    if (initialEdits) applyEdits(doc, initialEdits, map);
    return history<Working>(map);
  });
  /** Every change goes through here: a linked swapped part moved on one frame is moved on all its keyframes (lib/native/ops carryLinkedMoves). */
  const commitLinked = (h: History<Working>, next: Working) => commit(h, carryLinkedMoves((name) => h.present.get(name) ?? doc.symbols.get(name)?.timeline, next, (name) => doc.symbols.get(name)?.timeline));
  /** A layer of the open level as the Animate file has it: what a linked part's keyframes are measured against. */
  const fileLayerAt = (index: number) => (base ? fileLayerOf(base.layers, index, doc.symbols.get(symbol)?.timeline.layers) : undefined);
  const opened = useRef(hist.present);
  // Told once per change of the timelines (not again when only the callback is a new function).
  const emitted = useRef(hist.present);
  useEffect(() => {
    if (hist.present === emitted.current) return;
    emitted.current = hist.present;
    if (hist.present !== opened.current) onChange?.(editsOf(doc, new Map(hist.present)));
  }, [hist.present, doc, onChange]);
  // In place: after the scene's Undo / Redo, the timelines are the character's edits as the scene now has them (not saved again).
  const turnSeen = useRef(sceneHistory?.turn);
  useEffect(() => {
    if (!sceneHistory || sceneHistory.turn === turnSeen.current) return;
    turnSeen.current = sceneHistory.turn;
    const map = new Map<string, Timeline>();
    if (sceneHistory.edits) applyEdits(doc, sceneHistory.edits, map);
    // The selection stays unless the layers changed in number (then the old numbers point at other parts).
    const count = (w: Working) => (w.get(symbol) ?? doc.symbols.get(symbol)?.timeline)?.layers.length ?? 0;
    if (count(map) !== count(hist.present) || inLayer(map) !== inLayer(hist.present)) { setElIndex(null); setOthers([]); }
    if (cutting) dropCutPick();
    opened.current = map;
    emitted.current = map;
    selectReleased(hist.present, map);
    setHist(history<Working>(map));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneHistory?.turn]);
  // The symbols stepped into, pose first; each level after the first remembers where its instance stood in the one above (to carry parts between
  // levels and to draw it in place), and `at`: the frame the level above showed then and the instance's layer and index there (the levels around
  // the open one are drawn dimmed as they stood, without it).
  const [stack, setStack] = useState<Array<{ item: string; m: Matrix; at?: { frame: number; layer: number; el: number } }>>(() => [{ item: poses[0]?.item || "", m: IDENTITY }]);
  const symbol = stack[stack.length - 1].item;
  // A symbol stepped into is drawn in the character's colours as it is on the stage: the drawing is told where each open level sits
  // (the instances from the pose down to it), so a colour rule for "every use of" that symbol, or a part round it, matches inside it too.
  // Before the editor's own redraw (a layout effect runs before every passive one).
  useLayoutEffect(() => {
    renderer.clearLevelTrails();
    for (let k = 1; k < stack.length; k += 1) {
      const steps = stack.slice(1, k + 1).map((level) => level.at);
      if (steps.every(Boolean)) renderer.setLevelTrail(stack[k].item, renderer.trailOf(stack[0].item, steps as Array<{ frame: number; layer: number; el: number }>));
    }
    return () => renderer.clearLevelTrails();
  }, [stack, renderer]);
  const [frame, setFrame] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [layerIndex, setLayerIndex] = useState(0);
  const [elIndex, setElIndex] = useState<number | null>(null);
  /** Parts selected besides the main one (layerIndex/elIndex): shift-click adds, a drag box adds, they all move together. */
  const [others, setOthers] = useState<Sel[]>([]);
  // Edit multiple frames: the parts picked on the other keyframes between its markers (`at`: that keyframe's first frame).
  const [far, setFar] = useState<FarSel[]>([]);
  /** Several parts selected (Animate): their one transformation point, where it was dragged to (level space), for that selection only. */
  const [groupPivot, setGroupPivot] = useState<{ key: string; at: [number, number] } | null>(null);
  const [allLayers, setAllLayers] = useState(false);
  /** Point editing (A, Animate's Subselection tool): the selected drawn shape shows its anchor points, which can be dragged. */
  const [pointMode, setPointMode] = useState(false);
  /** In place: the keyframe picked in the timeline panel (its value boxes show it), and the panel's live preview of a keyframe drag. */
  const [keyPick, setKeyPick] = useState<{ layer: number; frame: number } | null>(null);
  /** In place: the right-click menu of a part (the older pose view's menu, shared). */
  const [partMenu, setPartMenu] = useState<{ x: number; y: number; hasPart: boolean } | null>(null);
  // Convert to Symbol (F8): the name is asked first (Animate).
  const [symbolName, setSymbolName] = useState<string | null>(null);
  const [panelPreview, setPanelPreview] = useState<Map<number, Layer> | null>(null);
  /** The selected anchors of the shape being point-edited, in its own space (click, Shift-click, a box; drawn filled). */
  const [selPts, setSelPts] = useState<Pt[]>([]);
  const togglePointMode = () => { const on = !pointMode; setPointMode(on); onPointTool?.(on); };
  useEffect(() => { if (pointTool !== undefined) setPointMode(pointTool); }, [pointTool]);
  // Swap's measures made ahead of time while the page is idle (this character's poses first): the panel opens with them there.
  const swapWarmFor = swap?.character.id, swapCharacters = swap?.characters;
  useEffect(() => { if (swapWarmFor && swapCharacters) warmSwaps(swapCharacters, swapWarmFor); }, [swapWarmFor, swapCharacters]);
  // A scene drawing tool (Open Select among them) does the point editing now: the older point tool stays off.
  useEffect(() => { if (drawTool) setPointMode(false); }, [drawTool]);
  /** The Pen's anchor tools (+, −, Shift+C) inside a pose: they work on the drawn shapes with the pose's own point operations. */
  const anchorTool = drawTool && (drawTool.mode === "add" || drawTool.mode === "delete" || drawTool.mode === "convert") ? drawTool.mode : null;
  const showsPoints = pointMode || Boolean(anchorTool);
  const [playing, setPlaying] = useState(false);
  const [playSeen, setPlaySeen] = useState(playToggle);
  if (playSeen !== playToggle) { setPlaySeen(playToggle); setPlaying((p) => !p); }
  const [drag, setDragState] = useState<Drag | null>(null);
  /** The drag as last set (not as last drawn): a release that comes before the screen has caught up with a slow move still keeps that move. */
  const dragNow = useRef<Drag | null>(null);
  const setDrag = useCallback((next: Drag | null) => { dragNow.current = next; setDragState(next); }, []);
  /** The ease while the Ease box is being dragged: the tween plays with it on the stage, nothing is kept until the drag ends. */
  const [easePreview, setEasePreview] = useState<{ layer: number; at: number; value: number } | null>(null);
  /** A Properties number while it is being dragged: shown on the stage, kept as one undo step when the drag ends. */
  const [valuePreview, setValuePreview] = useState<{ layer: number; next: Layer } | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, w: 500, h: 900 });
  /** In place: Space held (a drag then moves the scene's canvas), and such a move in progress (the pointer's last place). */
  const [spaceHeld, setSpaceHeld] = useState(false);
  const panDrag = useRef<{ x: number; y: number } | null>(null);
  const [panning, setPanning] = useState(false);
  /** In place: a Zoom tool press — where it started, and the box it has dragged (screen px) once it moved 5px. */
  const zoomDrag = useRef<{ x: number; y: number; alt: boolean; moved: boolean } | null>(null);
  const [zoomBox, setZoomBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // In place, a drawing tool's layer (Pen, Pencil, Brush, Circle, Rectangle, Open Select) takes no pointer itself: the canvas gets every
  // press, decides pan / zoom / menus once, then hands the rest to the tool here (one input route for every tool); the tool's cursor shows on the canvas.
  const toolInput = useRef<OverlayInput | null>(null);
  const [toolCursor, setToolCursor] = useState<string | null>(null);
  /** In place: where the pose sits on this stage's canvas (the pose's units -> canvas pixels), measured from the character on the scene. */
  const [placeM, setPlaceM] = useState<Matrix | null>(null);
  const [note, setNote] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Where the dimmed rest of the pose (below and above the part being edited) is drawn before it goes onto the stage. */
  const dimCanvases = useRef<{ below?: OffscreenCanvas; above?: OffscreenCanvas }>({});
  /** The stage's size on screen (CSS pixels); its canvas has the screen's own pixels (`density` per CSS pixel, as the scene draws), so the
   *  pose is as sharp inside as on the scene. In place it follows the scene's canvas area. */
  const [stageCss, setStageCss] = useState({ w: 570, h: 420 });
  useEffect(() => {
    const host = embedded?.stage;
    if (!host) return;
    const measure = () => { const r = host.getBoundingClientRect(); setStageCss({ w: Math.max(200, Math.floor(r.width)), h: Math.max(160, Math.floor(r.height)) }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [embedded?.stage]);
  // The screen's pixels per CSS pixel (2 on Retina / 4K; page zoom changes it too); followed live, as moving the window to another screen changes it.
  const [density, setDensity] = useState(() => (typeof window === "undefined" ? 1 : Math.max(0.5, Number(window.devicePixelRatio || 1))));
  useEffect(() => {
    let query: MediaQueryList | null = null;
    const update = () => {
      setDensity(Math.max(0.5, Number(window.devicePixelRatio || 1)));
      query?.removeEventListener("change", update);
      query = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`) || null;
      query?.addEventListener("change", update);
    };
    update();
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("resize", update); query?.removeEventListener("change", update); };
  }, []);
  const canvasW = Math.round(stageCss.w * density), canvasH = Math.round(stageCss.h * density);
  /** Canvas pixels for one unit of the marks' sizes (points, pick reach, box line): the sizes were made for 4/3 canvas pixels per CSS pixel,
   *  so they stay the same on screen at any density. */
  const ui = (density * 3) / 4;
  /** Set when a double-click steps into a part: the frame it was playing and the point clicked, in its own space, to select what lies under it once the new level is open. */
  const arriving = useRef<{ frame: number; at: [number, number] } | null>(null);

  const working = hist.present;
  const base = working.get(symbol) ?? doc.symbols.get(symbol)?.timeline;
  // The file's own words (its symbols and layers: "Aicb", "Nexk") are never misspelled (lib/spell).
  useEffect(() => {
    const words: string[] = [];
    for (const [item, one] of doc.symbols) { words.push(item.split("/").pop() || item); one.timeline?.layers.forEach((layer) => words.push(layer.fileName ?? layer.name)); }
    knowWords("file", words);
  }, [doc]);

  // A part in a group (⌘G inside a keyframe): picking it picks the whole group.
  useEffect(() => {
    if (!base || elIndex == null) return;
    const layer = base.layers[layerIndex];
    const els = layer ? resolveElements(layer, frame) : [];
    const g = els[elIndex]?.group;
    if (!g) return;
    const missing = els.map((el, i) => (el.group === g && i !== elIndex ? i : -1)).filter((i) => i >= 0 && !others.some((o) => o.layer === layerIndex && o.el === i));
    if (missing.length) setOthers((list) => [...list, ...missing.map((el) => ({ layer: layerIndex, el }))]);
  }, [base, elIndex, layerIndex, frame, others]);
  // ---- CB's drawing tools inside the character (lib/native/drawShape)
  /** Direct Selection: the outlines picked (ShapeRef ids) and, while a drag runs, their paths as they now are. */
  const [directIds, setDirectIds] = useState<string[]>([]);
  const [directLive, setDirectLive] = useState<Record<string, DrawPath[]> | null>(null);
  /** The Eraser being dragged: the layers as they are without what it took so far, by symbol. */
  const [eraseLive, setEraseLive] = useState<Map<string, Map<number, Layer>> | null>(null);
  /** Scissors (C): what its last cut left picked is shown, as Direct Selection shows it, until another tool is taken. */
  const cutting = stageTool?.kind === "cut" && !rigging;
  const [cutShows, setCutShows] = useState(false);
  useEffect(() => { if (!cutting) setCutShows(false); }, [cutting]);
  /** How many parts the picked layer's keyframe here holds: when an undo changes that (a cut, a paste), the old numbers are other parts. */
  const inLayer = (w: Working) => { const layer = (w.get(symbol) ?? doc.symbols.get(symbol)?.timeline)?.layers[layerIndex]; return layer ? resolveElements(layer, frame).length : 0; };
  /** What the cut left picked is gone (deleted, or the cut undone): its place may be another shape's now. */
  const dropCutPick = () => { setCutShows(false); setDirectIds([]); setElIndex(null); setOthers([]); };
  /** Add / Delete / Convert Anchor (+, −, ⇧C) after Direct Selection: the paths it picked stay picked, shown, and are what the tool works on (Illustrator). */
  const keepsDirect = directIds.length > 0 && (Boolean(anchorTool) || (cutting && cutShows));
  /**
   * The layers with these outlines changed (level-space CB paths, null = gone). A point that moves takes every copy of it with it, and a
   * curve that bends bends wherever the shape has it again (the fill outline, its stroke, the next fill sharing the edge), as in Animate.
   */
  const buildChanged = (changes: Record<string, DrawPath[] | null>): Map<string, Map<number, Layer>> => {
    const result = new Map<string, Map<number, Layer>>();
    if (!base) return result;
    const byElement = new Map<string, Array<[ShapeRef, DrawPath[] | null]>>();
    /** A symbol used twice is edited through the first of its places only (its other places follow, being the same symbol). */
    const ownerOf = new Map<string, number>();
    for (const [id, paths] of Object.entries(changes)) {
      const ref = shapeRefOf(id);
      if (!ref) continue;
      const part = ref.ctx >= 0 ? deep.parts[ref.ctx] : null;
      if (ref.ctx >= 0 && !part) continue;
      const name = part ? part.item : symbol;
      if (!ownerOf.has(name)) ownerOf.set(name, ref.ctx);
      if (ownerOf.get(name) !== ref.ctx) continue;
      const key = `${ref.ctx}:${ref.layer}:${ref.el}`;
      byElement.set(key, [...(byElement.get(key) || []), [ref, paths]]);
    }
    for (const list of byElement.values()) {
      const { ctx, layer, el } = list[0][0];
      const part = ctx >= 0 ? deep.parts[ctx] : null;
      const name = part ? part.item : symbol;
      const timeline = part ? working.get(part.item) ?? doc.symbols.get(part.item)?.timeline : base;
      if (!timeline) continue;
      const at = part ? part.frame : frame;
      if (!result.has(name)) result.set(name, new Map());
      const out = result.get(name)!;
      const now = out.get(layer) ?? timeline.layers[layer];
      const element = now && resolveElements(now, at)[el];
      if (!element || element.k !== "shape") continue;
      const em = part ? mulM(part.m, element.m) : element.m;
      const back = invertMatrix(em);
      const all = { f: element.fills.map((f) => f.paths.map((c) => drawPathOf(c, em, element))), s: element.strokes.map((st) => st.paths.map((c) => drawPathOf(c, em, element))) };
      const edited = new Set(list.map(([ref]) => `${ref.kind}:${ref.style}:${ref.path}`));
      const touched = new Set<string>();
      /** Other outlines that lost points (a point deleted is deleted from every copy of it): what is left of each. */
      const replaced = new Map<string, DrawPath[]>();
      const near = (a: { x: number; y: number }, x: number, y: number) => Math.abs(a.x - x) < NEAR_PT && Math.abs(a.y - y) < NEAR_PT;
      for (const [ref, paths] of list) {
        const before = all[ref.kind][ref.style]?.[ref.path];
        const after = paths?.length === 1 ? paths[0] : null;
        if (before && (!after || before.anchors.length !== after.anchors.length)) {
          const left = (paths || []).flatMap((p) => p.anchors);
          const gone = before.anchors.filter((a) => !left.some((b) => near(b, a.x, a.y)));
          if (gone.length) (["f", "s"] as const).forEach((kind) => all[kind].forEach((paths2, si) => paths2.forEach((other, pi) => {
            const key = `${kind}:${si}:${pi}`;
            if (edited.has(key)) return;
            const hit = new Set(other.anchors.map((a, i) => (gone.some((g) => near(a, g.x, g.y)) ? i : -1)).filter((i) => i >= 0));
            if (hit.size) replaced.set(key, deleteAnchorsSplit(other, hit));
          })));
          continue;
        }
        if (!before || !after || before.closed !== after.closed) continue;
        const moves = before.anchors.map((a, i) => ({ x: a.x, y: a.y, dx: after.anchors[i].x - a.x, dy: after.anchors[i].y - a.y })).filter((m) => Math.abs(m.dx) > NEAR_PT || Math.abs(m.dy) > NEAR_PT);
        const n = before.anchors.length, count = before.closed ? n : n - 1;
        const curves: Array<{ a: [number, number]; b: [number, number]; out: [number, number]; inn: [number, number] }> = [];
        for (let i = 0; i < count; i += 1) {
          const j = (i + 1) % n, oa = before.anchors[i], ob = before.anchors[j], na = after.anchors[i], nb = after.anchors[j];
          if (na.outX !== oa.outX || na.outY !== oa.outY || nb.inX !== ob.inX || nb.inY !== ob.inY || na.x !== oa.x || na.y !== oa.y || nb.x !== ob.x || nb.y !== ob.y)
            curves.push({ a: [oa.x, oa.y], b: [ob.x, ob.y], out: [na.outX, na.outY], inn: [nb.inX, nb.inY] });
        }
        if (!moves.length && !curves.length) continue;
        (["f", "s"] as const).forEach((kind) => all[kind].forEach((paths2, si) => paths2.forEach((other, pi) => {
          const key = `${kind}:${si}:${pi}`;
          if (edited.has(key)) return;
          const old = other.anchors.map((a) => [a.x, a.y] as [number, number]);
          let changed = false;
          const anchors = other.anchors.map((a) => { const m = moves.find((mv) => near(a, mv.x, mv.y)); if (!m) return a; changed = true; return shiftAnchor(a, m.dx, m.dy); });
          const on = other.anchors.length, ocount = other.closed ? on : on - 1;
          for (let i = 0; i < ocount; i += 1) {
            const j = (i + 1) % on;
            for (const c of curves) {
              const same = near({ x: old[i][0], y: old[i][1] }, c.a[0], c.a[1]) && near({ x: old[j][0], y: old[j][1] }, c.b[0], c.b[1]);
              const reverse = near({ x: old[i][0], y: old[i][1] }, c.b[0], c.b[1]) && near({ x: old[j][0], y: old[j][1] }, c.a[0], c.a[1]);
              if (!same && !reverse) continue;
              const outP = same ? c.out : c.inn, inP = same ? c.inn : c.out;
              anchors[i] = { ...anchors[i], outX: outP[0], outY: outP[1] };
              anchors[j] = { ...anchors[j], inX: inP[0], inY: inP[1] };
              changed = true;
            }
          }
          if (changed) { all[kind][si][pi] = { ...other, anchors }; touched.add(key); }
        })));
      }
      const rebuild = (kind: "f" | "s", si: number, pi: number, original: (typeof element.fills)[number]["paths"][number]) => {
        const key = `${kind}:${si}:${pi}`;
        const change = list.find(([ref]) => `${ref.kind}:${ref.style}:${ref.path}` === key);
        if (change) return change[1] ? change[1].filter((p) => p.anchors.length >= 2).map((p) => cmdsOfDrawPath(p, back, kind === "f")) : [];
        const left = replaced.get(key);
        if (left) return left.filter((p) => p.anchors.length >= 2).map((p) => cmdsOfDrawPath(p, back, kind === "f"));
        return touched.has(key) ? [cmdsOfDrawPath(all[kind][si][pi], back, kind === "f")] : [original];
      };
      const next = {
        ...element,
        fills: element.fills.map((f, si) => ({ ...f, paths: f.paths.flatMap((c, pi) => rebuild("f", si, pi, c)) })),
        strokes: element.strokes.map((st, si) => ({ ...st, paths: st.paths.flatMap((c, pi) => rebuild("s", si, pi, c)) })),
      };
      const empty = next.fills.every((f) => !f.paths.length) && next.strokes.every((st) => !st.paths.length);
      out.set(layer, empty ? setKeyElements(now, at, (els) => els.filter((_, i) => i !== el)) : setElement(now, at, el, () => next));
    }
    return result;
  };
  /**
   * The drawn shapes Direct Selection reaches from the open level: its own, and (Illustrator: Direct Selection goes through groups) those
   * inside every part on it, however deep, at the frame each part shows and placed where it is drawn. Hidden and locked layers are left
   * out at every depth, and so are guide and mask layers inside parts and parts locked in the Library. One CB path per fill outline and
   * stroke line, in level units; `shapes` lists them top first for a click inside a fill.
   */
  const reachesShapes = stageTool?.kind === "bucket" || stageTool?.kind === "cut" || stageTool?.kind === "erase";
  const deep = useMemo((): { drawings: EditorObject[]; parts: DeepPart[]; shapes: DeepShape[] } => {
    const drawings: EditorObject[] = [], parts: DeepPart[] = [], shapes: DeepShape[] = [];
    // Direct Selection, and the Paint Bucket and Scissors, reach shapes through the parts.
    if ((drawTool?.mode !== "direct" && !keepsDirect && !reachesShapes) || !base) return { drawings, parts, shapes };
    const locked = new Set(libraryStateOf(working).locked || []);
    /** Every filled outline of a mask layer, through the parts on it, in level space. */
    const maskFills = (layer: Layer, at: number, m: Matrix | null, depth: number): DrawPath[] => {
      if (layer.off) return [];
      const offset = layerStateAt(layer, at)?.offset ?? 0;
      return resolveElements(layer, at).flatMap((el) => {
        const full = m ? mulM(m, el.m) : el.m;
        if (el.k === "shape") return el.fills.flatMap((f) => f.paths.map((c) => drawPathOf(c, full)));
        const inner = el.k === "instance" && depth < 16 ? working.get(el.item) ?? doc.symbols.get(el.item)?.timeline : undefined;
        if (el.k !== "instance" || !inner) return [];
        const innerAt = innerFrame(el, offset, inner.length);
        return inner.layers.filter((l) => l.type !== "folder" && l.type !== "guide" && l.type !== "mask").flatMap((l) => maskFills(l, innerAt, full, depth + 1));
      });
    };
    const walk = (timeline: Timeline, at: number, m: Matrix | null, ctx: number, depth: number, clips: MaskClip[], top: { layer: number; el: number } | null = null) => {
      const masks = new Map<number, MaskClip>();
      timeline.layers.forEach((layer, li) => {
        if (layer.type === "folder" || layer.off || layer.locked) return;
        // In a folder whose eye is off: not drawn.
        for (let up = layer.parent, guard = 0; up != null && guard < 30; up = timeline.layers[up]?.parent ?? null, guard += 1) if (timeline.layers[up]?.type === "folder" && timeline.layers[up]?.off) return;
        let own = clips;
        if (layer.parent != null && timeline.layers[layer.parent]?.type === "mask") {
          const clip = masks.get(layer.parent) ?? { fills: maskFills(timeline.layers[layer.parent], at, m, depth) };
          masks.set(layer.parent, clip);
          own = [...clips, clip];
        }
        if (ctx >= 0 && (layer.type === "guide" || layer.type === "mask")) return;
        const els = resolveElements(layer, at);
        const offset = layerStateAt(layer, at)?.offset ?? 0;
        for (let ei = els.length - 1; ei >= 0; ei -= 1) {
          const el = els[ei];
          if (el.off || el.locked) continue;
          const full = m ? mulM(m, el.m) : el.m;
          if (el.k === "shape") {
            const prefix = ctx >= 0 ? `nsub:${ctx}:${li}:${ei}` : `nshape:${li}:${ei}`;
            shapes.push({ ctx, layer: li, el: ei, m: full, shape: el, prefix: `${prefix}:`, clips: own, mask: layer.type === "mask" });
            const add = (kind: "f" | "s", si: number, pi: number, cmds: (typeof el.fills)[number]["paths"][number]) => {
              const path = drawPathOf(cmds, full, el);
              if (path.anchors.length < 2) return;
              drawings.push({ id: `${prefix}:${kind}:${si}:${pi}`, type: "drawing", name: "Shape", x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0, paths: [path] });
            };
            el.fills.forEach((f, si) => f.paths.forEach((c, pi) => add("f", si, pi, c)));
            el.strokes.forEach((st, si) => st.paths.forEach((c, pi) => add("s", si, pi, c)));
          } else if (el.k === "instance" && depth < 16 && !locked.has(el.item) && el.alpha !== 0) {
            const inner = working.get(el.item) ?? doc.symbols.get(el.item)?.timeline;
            if (!inner) continue;
            const innerAt = innerFrame(el, offset, inner.length);
            const place = top ?? { layer: li, el: ei };
            const part = parts.push({ item: el.item, frame: innerAt, m: full, top: place }) - 1;
            walk(inner, innerAt, full, part, depth + 1, own, place);
          }
        }
      });
    };
    walk(base, frame, null, -1, 0, []);
    return { drawings, parts, shapes };
  }, [drawTool?.mode, keepsDirect, reachesShapes, base, frame, working, doc]);
  const nativeDrawings = deep.drawings;
  const drawPreview = useMemo(() => eraseLive ?? (directLive && base ? buildChanged(directLive) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [eraseLive, directLive, base, frame, deep]);
  /** Parts being edited by a Direct Selection drag: their timelines with the drag laid over them (painted in place of the saved ones). */
  const deepPreview = useMemo((): Array<[string, Timeline]> => {
    if (!drawPreview) return [];
    const list: Array<[string, Timeline]> = [];
    for (const [name, layers] of drawPreview) {
      if (name === symbol) continue;
      const timeline = working.get(name) ?? doc.symbols.get(name)?.timeline;
      if (timeline) list.push([name, { ...timeline, layers: timeline.layers.map((l, i) => layers.get(i) ?? l) }]);
    }
    return list;
  }, [drawPreview, symbol, working, doc]);
  /**
   * Alt with the Pencil or the Brush (Illustrator's Smooth tool) smooths the drawn shape picked on the open level: handed to the drawing
   * layer as one drawing whose paths are the shape's fill outlines and stroke lines, each written back to its own outline (`refs`).
   */
  const smoothTarget = useMemo((): { item: EditorObject; refs: string[] } | null => {
    if (drawTool?.mode !== "pencil" || !base || elIndex == null) return null;
    const layer = base.layers[layerIndex];
    if (!layer || layer.type === "folder" || layer.locked || layer.off) return null;
    const el = resolveElements(layer, frame)[elIndex];
    if (!el || el.k !== "shape") return null;
    const refs: string[] = [], paths: DrawPath[] = [];
    const add = (kind: "f" | "s", si: number, pi: number, cmds: (typeof el.fills)[number]["paths"][number]) => {
      const path = drawPathOf(cmds, el.m, el);
      if (path.anchors.length < 2) return;
      refs.push(`nshape:${layerIndex}:${elIndex}:${kind}:${si}:${pi}`);
      paths.push(path);
    };
    el.fills.forEach((f, si) => f.paths.forEach((c, pi) => add("f", si, pi, c)));
    el.strokes.forEach((st, si) => st.paths.forEach((c, pi) => add("s", si, pi, c)));
    if (!paths.length) return null;
    return { item: { id: `nsmooth:${layerIndex}:${elIndex}`, type: "drawing", name: "Shape", x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, startTime: 0, paths }, refs };
  }, [drawTool?.mode, base, frame, layerIndex, elIndex]);
  const smoothSplit = (id: string, paths: DrawPath[] | null): Record<string, DrawPath[]> | null => {
    if (!smoothTarget || id !== smoothTarget.item.id || !paths || paths.length !== smoothTarget.refs.length) return null;
    return Object.fromEntries(smoothTarget.refs.map((ref, i) => [ref, [paths[i]]]));
  };
  /** Several outline edits from one action are one undo step. */
  const pendingEdits = useRef<Record<string, DrawPath[] | null> | null>(null);
  /** Option+drag (Direct Selection): shapes (`ctx:layer:el`) whose copy stays where it was, just below the dragged one. */
  const pendingCopies = useRef<string[] | null>(null);
  const flushRef = useRef<() => void>(() => {});
  flushRef.current = () => {
    const changes = pendingEdits.current;
    const copied = pendingCopies.current;
    pendingEdits.current = null;
    pendingCopies.current = null;
    if (!changes || !base) return;
    const changed = buildChanged(changes);
    if (!changed.size) return;
    if (copied?.length) {
      // Each copied shape as it was goes back in at its place; the dragged one sits just above it.
      const byLayer = new Map<string, Array<{ el: number; ctx: number }>>();
      for (const key of copied) {
        const [ctx, layer, el] = key.split(":").map(Number);
        const part = ctx >= 0 ? deep.parts[ctx] : null;
        const name = part ? part.item : symbol;
        const at = `${name}\u0000${layer}`;
        byLayer.set(at, [...(byLayer.get(at) || []), { el, ctx }]);
      }
      for (const [at, list] of byLayer) {
        const [name, layerText] = at.split("\u0000"), layer = Number(layerText);
        const part = list[0].ctx >= 0 ? deep.parts[list[0].ctx] : null;
        const timeline = name === symbol ? base : working.get(name) ?? doc.symbols.get(name)?.timeline;
        const now = changed.get(name)?.get(layer), before = timeline?.layers[layer];
        if (!now || !before) continue;
        const when = part ? part.frame : frame;
        const originals = resolveElements(before, when);
        const order = [...list].sort((a, b) => b.el - a.el);
        changed.get(name)!.set(layer, setKeyElements(now, when, (els) => {
          const out = [...els];
          order.forEach(({ el }) => { if (originals[el]) out.splice(el, 0, originals[el]); });
          return out;
        }));
      }
    }
    // The open level and every part edited through it: one undo step.
    const map = new Map(working);
    for (const [name, edited] of changed) {
      const timeline = name === symbol ? base : working.get(name) ?? doc.symbols.get(name)?.timeline;
      if (!timeline || !edited.size) continue;
      const layers = timeline.layers.map((l, i) => edited.get(i) ?? l);
      map.set(name, { ...timeline, layers, length: lengthOf(layers) });
    }
    setHist((h) => commitLinked(h, map));
    setDirectLive(null);
  };
  /** Option+drag with Direct Selection: the shapes these outlines belong to are copied (in the next flush); their new ids. */
  const copyShapes = (ids: string[]): Record<string, string> => {
    const keys = [...new Set(ids.map((id) => { const ref = shapeRefOf(id); return ref ? `${ref.ctx}:${ref.layer}:${ref.el}` : ""; }).filter(Boolean))];
    if (!keys.length) return {};
    if (!pendingEdits.current) { pendingEdits.current = {}; queueMicrotask(() => flushRef.current()); }
    pendingCopies.current = keys;
    // A copy goes in below each shape, so the shapes (and any later on their layer) move one place up.
    const above = (ctx: number, layer: number, el: number) => keys.filter((k) => { const [c, l, e] = k.split(":").map(Number); return c === ctx && l === layer && e <= el; }).length;
    const renameOf = (id: string) => {
      const ref = shapeRefOf(id);
      if (!ref) return id;
      const up = above(ref.ctx, ref.layer, ref.el);
      if (!up) return id;
      const bits = id.split(":"), at = bits[0] === "nsub" ? 4 : 2;
      bits[at] = String(ref.el + up);
      return bits.join(":");
    };
    const renames: Record<string, string> = {};
    nativeDrawings.forEach((d) => { const next = renameOf(d.id); if (next !== d.id) renames[d.id] = next; });
    setDirectIds((was) => was.map((id) => renames[id] ?? id));
    if (elIndex != null) { const up = above(-1, layerIndex, elIndex); if (up) setElIndex(elIndex + up); }
    return renames;
  };
  const queueEdit = (id: string, paths: DrawPath[] | null) => {
    if (!pendingEdits.current) { pendingEdits.current = {}; queueMicrotask(() => flushRef.current()); }
    pendingEdits.current[id] = paths;
  };
  const probeCtx = useRef<CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null>(null);
  /** A deep shape in level space, worked out once: its box (lines included), its lines and its fills. */
  const deepArt = useRef(new WeakMap<DeepShape, { box: [number, number, number, number]; lines: Array<{ id: string; path: DrawPath; half: number; seen: boolean }>; fills: Array<{ path: Path2D; seen: boolean }> }>());
  const artOf = (entry: DeepShape) => {
    const had = deepArt.current.get(entry);
    if (had) return had;
    const { m, shape, prefix } = entry, grow = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
    const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
    const take = (path: DrawPath, half: number) => path.anchors.forEach((a) => {
      box[0] = Math.min(box[0], Math.min(a.x, a.inX, a.outX) - half); box[1] = Math.min(box[1], Math.min(a.y, a.inY, a.outY) - half);
      box[2] = Math.max(box[2], Math.max(a.x, a.inX, a.outX) + half); box[3] = Math.max(box[3], Math.max(a.y, a.inY, a.outY) + half);
    });
    const lines = shape.strokes.flatMap((st, si) => st.paths.map((c, pi) => {
      const path = drawPathOf(c, m, shape), half = (st.style.w / 2) * grow;
      take(path, half);
      return { id: `${prefix}s:${si}:${pi}`, path, half, seen: solidity(st.style.fill) > 0.02 };
    }));
    const fills = shape.fills.map((f) => {
      const paths = f.paths.map((c) => drawPathOf(c, m, shape));
      paths.forEach((path) => take(path, 0));
      return { path: new Path2D(paths.map((path) => pathD(path)).join(" ")), seen: solidity(f.style) > 0.02 };
    });
    const made = { box, lines, fills };
    deepArt.current.set(entry, made);
    return made;
  };
  type LevelPoint = { x: number; y: number };
  const inPath = (path: Path2D, p: LevelPoint, rule: CanvasFillRule) => {
    if (!probeCtx.current) probeCtx.current = new OffscreenCanvas(4, 4).getContext("2d");
    return Boolean(probeCtx.current?.isPointInPath(path, p.x, p.y, rule));
  };
  /** Whether every mask over a shape lets it show at this point. */
  const unmasked = (entry: DeepShape, p: LevelPoint) => entry.clips.every((clip) => inPath(clip.path ??= new Path2D(clip.fills.map((path) => pathD(path)).join(" ")), p, "nonzero"));
  /** What is painted under a level point (the top shape): its line (the one outline), or its fill (all the shape's outlines). */
  const hitShape = (world: LevelPoint): { inside: string[] } | { line: string } | null => {
    if (!base) return null;
    // Top first, through the parts (deep.shapes).
    for (const entry of deep.shapes) {
      const { box, lines, fills } = artOf(entry);
      if (world.x < box[0] || world.x > box[2] || world.y < box[1] || world.y > box[3] || !unmasked(entry, world)) continue;
      const line = lines.find((l) => hitSegment(l.path, world, l.half));
      if (line && nativeDrawings.some((d) => d.id === line.id)) return { line: line.id };
      if (fills.some((f) => inPath(f.path, world, "evenodd"))) return { inside: nativeDrawings.filter((d) => d.id.startsWith(entry.prefix)).map((d) => d.id) };
    }
    return null;
  };
  /** Whether a spot of an outline is out of sight: cut away by a mask, or behind a line or fill of a shape above it (Illustrator: not picked). */
  const covered = (id: string, at: LevelPoint) => {
    const own = deep.shapes.findIndex((entry) => id.startsWith(entry.prefix));
    if (own < 0 || deep.shapes[own].mask) return false;
    if (!unmasked(deep.shapes[own], at)) return true;
    return deep.shapes.slice(0, own).some((entry) => {
      if (entry.mask) return false;
      const { box, lines, fills } = artOf(entry);
      if (at.x < box[0] || at.x > box[2] || at.y < box[1] || at.y > box[3]) return false;
      return (fills.some((f) => f.seen && inPath(f.path, at, "evenodd")) || lines.some((l) => l.seen && hitSegment(l.path, at, l.half))) && unmasked(entry, at);
    });
  };
  /** A finished drawing goes into the picked layer's keyframe at this frame, on top of what is there, and is picked. */
  const addDrawn = (object: EditorObject | null) => {
    if (!object || !base) return;
    const shape = shapeFromDrawing(object);
    if (!shape) return;
    const layer = base.layers[layerIndex];
    if (!layer || layer.type === "folder" || layer.locked || layer.off || holdsSound(layer)) {
      const text = holdsSound(layer) ? `${SOUND_ONLY}: pick another layer to draw on.` : "Pick a layer to draw on (not a folder, a locked or a hidden layer).";
      setNote(text); onNotice?.(text);
      return;
    }
    const next = setKeyElements(layer, frame, (els) => [...els, shape]);
    const layers = base.layers.map((l, i) => (i === layerIndex ? next : l));
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    setElIndex(resolveElements(next, frame).length - 1);
    setOthers([]);
  };
  // The timeline on screen: the working copy with a drag in progress laid over it.
  const shown: Timeline | undefined = useMemo(() => {
    if (!base) return undefined;
    const ownPreview = drawPreview?.get(symbol);
    if (ownPreview) return { ...base, layers: base.layers.map((l, i) => ownPreview.get(i) ?? l) };
    if ((drag?.kind === "part" || drag?.kind === "point" || drag?.kind === "pull" || drag?.kind === "bend" || drag?.kind === "anchors" || drag?.kind === "handle" || drag?.kind === "pivot") && drag.preview) return { ...base, layers: base.layers.map((l, i) => drag.preview!.get(i) ?? l) };
    if (panelPreview) return { ...base, layers: base.layers.map((l, i) => panelPreview.get(i) ?? l) };
    if (easePreview) return { ...base, layers: base.layers.map((l, i) => (i === easePreview.layer ? setEase(l, easePreview.at, easeOfNumber(easePreview.value)) : l)) };
    if (valuePreview) return { ...base, layers: base.layers.map((l, i) => (i === valuePreview.layer ? valuePreview.next : l)) };
    return base;
  }, [base, drag, easePreview, valuePreview, panelPreview, drawPreview]);
  const length = shown?.length || 1;
  const playLength = playLengthOf(shown);
  // Opened in place: on the frame the scene shows at its playhead (looping round, or held on the last frame), not frame 1 (Animate).
  const startFrame = () => {
    if (!startAt) return 0;
    const raw = Math.max(0, Math.floor((startAt.seekMs / 1000) * (doc.fps || 24) + 1e-6));
    return startAt.loop ? raw % length : Math.min(length - 1, raw);
  };
  const startedAt = useRef(false);
  useEffect(() => {
    if (startedAt.current || !startAt || !shown) return;
    startedAt.current = true;
    setFrame(startFrame());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAt, shown, length, doc.fps]);
  const fps = doc.fps;
  // Lip sync in place: at the pose's own level its mouth talks as on the scene. The head and the wide open mouth move with the voice while it
  // plays only: with the pose standing still the parts stay where they are picked and dragged.
  const onScene = useContext(PoseSoundContext), sceneShift = poseShift(onScene, playLength, fps);
  const lipHere = startAt && onScene?.lip && stack.length === 1 ? onScene.character.lipSync : undefined;
  const lipAt = sceneShift + frame / fps, faceNow = faceAt(lipHere, lipAt), saying = faceNow.mouth, voicing = playing ? talkAt(lipHere, lipAt) : null;
  const lipKey = saying ? JSON.stringify([saying, voicing, faceNow.lent, faceNow.brows]) : "";
  const talkingParts = useRef<{ shown: unknown; key: string; parts: TalkParts } | null>(null);
  const moodNow = useRef<{ shown: unknown; key: string; brows: Swapped } | null>(null);
  /** Draws with the talking mouth (`overrides` are set); what the shared renderer had is put back. */
  const withMouth = (draw: () => void) => {
    const { mouth, talk, lent, brows } = renderer;
    renderer.mouth = saying; renderer.lent = (saying && faceNow.lent) || null; renderer.talk = null; renderer.brows = null;
    if (faceNow.brows) {
      const key = JSON.stringify(faceNow.brows);
      if (moodNow.current?.shown !== shown || moodNow.current?.key !== key) moodNow.current = { shown, key, brows: moodBrows(renderer, faceNow.brows) };
      renderer.brows = moodNow.current!.brows;
    }
    if (voicing) {
      const { mouths } = faceNow, key = mouths.join("|");
      if (talkingParts.current?.shown !== shown || talkingParts.current?.key !== key) talkingParts.current = { shown, key, parts: talkPartsOf(renderer, symbol, mouths, faceNow.lent) };
      renderer.talk = { now: voicing, parts: talkingParts.current!.parts };
    }
    try { draw(); } finally { renderer.mouth = mouth; renderer.talk = talk; renderer.lent = lent; renderer.brows = brows; }
  };
  const tellTime = startAt && stack.length === 1 ? onScene?.lip?.onTime : undefined, lipSeek = startAt && stack.length === 1 ? onScene?.lip?.seek : undefined;
  useEffect(() => { if (!playing) tellTime?.(lipAt); }, [tellTime, playing, lipAt]);
  useEffect(() => {
    if (!lipSeek) return;
    lipSeek.current = (seconds) => { setPlaying(false); setFrame(Math.max(0, Math.min(playLength - 1, Math.round((seconds - sceneShift) * fps)))); };
    return () => { lipSeek.current = null; };
  }, [lipSeek, playLength, sceneShift, fps]);

  // ---- editing
  const edit = useCallback((change: (layer: Layer, index: number) => Layer, only?: number) => {
    if (!base) return;
    const target = (i: number) => (only != null ? i === only : allLayers || i === layerIndex);
    const layers = base.layers.map((l, i) => (target(i) ? change(l, i) : l));
    const next: Timeline = { ...base, layers, length: lengthOf(layers) };
    const map = new Map(working);
    map.set(symbol, next);
    setHist((h) => commitLinked(h, map));
  }, [base, working, symbol, layerIndex, allLayers]);

  const commands = useMemo(() => ({
    "insert-frame": () => edit((l) => insertFrames(l, frame, range[1] - range[0] + 1)),
    "remove-frames": () => { edit((l) => removeFrames(l, range[0], range[1])); setFrame(range[0]); setRange([range[0], range[0]]); },
    "insert-keyframe": () => edit((l) => insertKeyframe(l, frame)),
    "blank-keyframe": () => edit((l) => insertBlankKeyframe(l, frame)),
    "clear-keyframe": () => edit((l) => clearKeyframe(l, frame)),
  }), [edit, frame, range]);

  // ---- Copy / Cut / Paste Frames: the selected frames (frames range[0]…range[1]) of the picked layer, or of every layer with "all layers".
  const [hasFrames, setHasFrames] = useState(Boolean(frameClipboard));
  /** Where the last press was: ⌘C / ⌘V act on frames after a press in the timeline, on parts after a press on the stage (as Animate's focus). */
  const focusRef = useRef<"stage" | "timeline">("stage");
  const frameLayers = (): number[] => (base ? (allLayers ? base.layers.map((l, i) => (l.type === "folder" ? -1 : i)).filter((i) => i >= 0) : [layerIndex]) : []);
  const copyFramesCmd = useCallback((cut = false) => {
    if (!base) return;
    const chosen = frameLayers().filter((i) => base.layers[i]);
    if (!chosen.length) return;
    const [from, to] = range;
    const first = chosen[0];
    frameClipboard = { clips: chosen.map((i) => ({ offset: i - first, clip: copyFrames(base.layers[i], from, to) })), from, layer: first, symbol };
    setHasFrames(true);
    const what = `${to - from + 1} frame${to > from ? "s" : ""}${chosen.length > 1 ? ` of ${chosen.length} layers` : ""}`;
    if (!cut) { setNote(`Copied ${what}`); return; }
    const layers = base.layers.map((l, i) => (chosen.includes(i) && !l.locked ? cutFrames(l, from, to).layer : l));
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    setNote(`Cut ${what}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, working, symbol, range, allLayers, layerIndex]);
  const pasteFramesCmd = useCallback((inPlace = false) => {
    const clip = frameClipboard;
    if (!base || !clip) { setNote("Nothing to paste: copy frames first (⌥⌘C)"); return; }
    // With "all layers" the frames go back onto the layers they came from; otherwise onto the picked layer and the ones below it.
    const first = inPlace || (allLayers && clip.clips.length > 1) ? clip.layer : layerIndex, at = inPlace ? clip.from : range[0];
    let skipped = 0;
    const layers = base.layers.slice();
    for (const { offset, clip: c } of clip.clips) {
      const i = first + offset, layer = layers[i];
      if (!layer || layer.type === "folder" || layer.locked || (holdsSound(layer) && clipHasArt(c))) { skipped += 1; continue; }
      layers[i] = pasteFrames(layer, at, c);
    }
    if (skipped === clip.clips.length) { setNote("These layers can't take the frames (locked, folders, audio layers, or past the last layer)"); return; }
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    const length = Math.max(...clip.clips.map((c) => c.clip.length));
    setLayerIndex(first); setFrame(at); setRange([at, at + length - 1]);
    setNote(`Pasted ${length} frame${length > 1 ? "s" : ""}${skipped ? ` (${skipped} layer${skipped > 1 ? "s" : ""} skipped: locked, folders, audio layers or past the last layer)` : ""}`);
  }, [base, working, symbol, layerIndex, range, allLayers]);
  const framesRef = useRef({ copy: copyFramesCmd, paste: pasteFramesCmd });
  framesRef.current = { copy: copyFramesCmd, paste: pasteFramesCmd };

  // An undo that adds or removes layers (a paste) leaves the old layer numbers pointing at other parts, so the selection goes; otherwise it stays.
  const stepHistory = (step: (h: History<Working>) => History<Working>) => {
    const next = step(hist);
    const count = (w: Working) => (w.get(symbol) ?? doc.symbols.get(symbol)?.timeline)?.layers.length ?? 0;
    if (count(next.present) !== count(hist.present) || inLayer(next.present) !== inLayer(hist.present)) { setElIndex(null); setOthers([]); }
    if (cutting) dropCutPick();
    selectReleased(hist.present, next.present);
    setHist(next);
  };
  /** What an Undo / Redo unlocks or shows again on this level comes back selected, as ⌥⌘2 / ⌥⌘3 bring it back. */
  function selectReleased(before: Working, after: Working) {
    const layersOfLevel = (w: Working) => (w.get(symbol) ?? doc.symbols.get(symbol)?.timeline)?.layers;
    const was = layersOfLevel(before), now = layersOfLevel(after);
    const back = was && now && was.length === now.length ? released(was, now, frame) : [];
    if (!back.length) return;
    setLayerIndex(back[0].layer); setElIndex(back[0].el); setOthers(back.slice(1)); setFar([]);
  }
  /** Delete layer: the layers of the selected parts, or the layer picked in the timeline when no part is selected. */
  const selectAllRef = useRef<() => boolean>(() => false);
  const deleteSelected = useCallback(() => {
    if (!base) return;
    const picked = [...(elIndex != null ? [{ layer: layerIndex, el: elIndex }] : []), ...others];
    const farGone = farPicked();
    if (picked.length || farGone.length) {
      // Illustrator: the picked parts and shapes go, not their whole layers; a layer left with nothing on any frame goes with them.
      const byLayer = new Map<number, Set<number>>();
      picked.forEach((o) => { if (!byLayer.has(o.layer)) byLayer.set(o.layer, new Set()); byLayer.get(o.layer)!.add(o.el); });
      let layers = base.layers.map((l, i) => { const gone = byLayer.get(i); return gone && !l.locked ? setKeyElements(l, frame, (els) => els.filter((_, ei) => !gone.has(ei))) : l; });
      // Edit multiple frames: those picked on other keyframes go from their own keyframe (which stays, blank when nothing is left).
      farGone.forEach((f) => { if (!byLayer.has(f.layer)) byLayer.set(f.layer, new Set()); });
      layers = layers.map((l, i) => (l.locked || !farGone.some((f) => f.layer === i) ? l : { ...l, frames: l.frames.map((key) => {
        const gone = new Set(farGone.filter((f) => f.layer === i && f.at === key.i).map((f) => f.el));
        return gone.size ? { ...key, morph: undefined, elements: key.elements.filter((_, ei) => !gone.has(ei)) } : key;
      }) }));
      // A layer is kept, empty, as in Illustrator, unless what went from it were parts (symbols: the older "delete the part's layer") and it plays no sound.
      const partsOnly = (i: number) => [...(byLayer.get(i) || [])].every((ei) => resolveElements(base.layers[i], frame)[ei]?.k === "instance");
      const emptied = [...byLayer.keys()].filter((i) => layers[i] && layers[i].type !== "folder" && partsOnly(i) && layers[i].frames.every((k) => !k.elements.length && !k.sound));
      if (emptied.length) layers = deleteLayers(layers, emptied);
      const map = new Map(working);
      map.set(symbol, { ...base, layers, length: lengthOf(layers) });
      setHist((h) => commitLinked(h, map));
      setLayerIndex(Math.max(0, Math.min(layerIndex, layers.length - 1))); setElIndex(null); setOthers([]); setFar([]);
      setNote(`Deleted ${picked.length + farGone.length > 1 ? `${picked.length + farGone.length} parts` : "the part"}${emptied.length ? ` (and ${emptied.length > 1 ? `${emptied.length} layers left empty` : "its layer, left empty"})` : ""}`);
      return;
    }
    // Nothing picked on the stage: Delete does nothing (Illustrator); a layer goes only when it was just picked in the timeline.
    if (focusRef.current !== "timeline") { setNote("Pick a part or shape to delete it (a layer is deleted from the timeline)"); return; }
    const chosen = [layerIndex];
    const doomed = [...new Set(chosen)].filter((i) => i >= 0 && i < base.layers.length);
    if (!doomed.length) return;
    const layers = deleteLayers(base.layers, doomed);
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    setLayerIndex(0); setElIndex(null); setOthers([]);
    setNote(`Deleted ${doomed.length > 1 ? `${doomed.length} layers` : `layer ${base.layers[doomed[0]].name}`}`);
  }, [base, working, symbol, elIndex, layerIndex, others, frame, far]);
  const deleteRef = useRef<() => void>(() => {});
  deleteRef.current = () => { if (!deletePointsRef.current()) deleteSelected(); };
  const deletePointsRef = useRef<() => boolean>(() => false);
  const togglePointRef = useRef(togglePointMode);
  togglePointRef.current = togglePointMode;
  /** The eye: hides or shows one layer (undoable). */
  const toggleEye = (index: number) => { const layer = base?.layers[index]; if (layer) { edit((l) => setLayerOff(l, !layer.off), index); } };
  /** The padlock (undoable): a locked layer's parts cannot be picked or changed on the stage; what was selected on it is let go. */
  const toggleLock = (index: number) => {
    const layer = base?.layers[index];
    if (!layer) return;
    edit((l) => setLayerLocked(l, !layer.locked), index);
    if (!layer.locked) { if (layerIndex === index) setElIndex(null); setOthers((o) => o.filter((x) => x.layer !== index)); }
  };
  /** ⌘2 lock / ⌘3 hide the picked parts; ⌥⌘2 / ⌥⌘3 unlock / show everything here (lib/native/lockHide). One undo step. */
  const lockHideRef = useRef<(kind: LockKind, all: boolean) => void>(() => {});
  lockHideRef.current = (kind, all) => {
    if (!base) return;
    const picked = selected();
    if (!all && !picked.length) { setNote(`Click a part first, then ${kind}`); return; }
    const layers = all ? unlockOrShowAll(base.layers, kind) : lockOrHide(base.layers, frame, picked, kind);
    if (layers === base.layers) return;
    const map = new Map(working);
    map.set(symbol, { ...base, layers });
    setHist((h) => commitLinked(h, map));
    // ⌘2 / ⌘3 let go of what they took; ⌥ brings it back selected (Illustrator), in place of what was picked before.
    const back = all ? released(base.layers, layers, frame) : [];
    if (back.length) setLayerIndex(back[0].layer);
    setElIndex(back[0]?.el ?? null); setOthers(back.slice(1)); setFar([]);
    setNote(all ? (kind === "lock" ? "Everything unlocked" : "Everything shown") : (kind === "lock" ? "Locked: ⌥⌘2 unlocks all" : "Hidden: ⌥⌘3 shows all"));
  };
  // A locked or hidden part is never left picked (a layer picked by its name, a keyframe reached by stepping).
  useEffect(() => {
    if (!base) return;
    const barred = (sel: { layer: number; el: number }) => {
      const layer = base.layers[sel.layer], part = layer && resolveElements(layer, frame)[sel.el];
      return Boolean(part && (part.locked || part.off));
    };
    if (elIndex != null && barred({ layer: layerIndex, el: elIndex })) setElIndex(null);
    if (others.some(barred)) setOthers(others.filter((sel) => !barred(sel)));
  }, [base, frame, elIndex, layerIndex, others]);
  const [renaming, setRenaming] = useState<number | null>(null);
  const commitRename = (index: number, name: string) => {
    setRenaming(null);
    if (!base) return;
    const layers = renameLayer(base.layers, index, name);
    if (layers === base.layers) return;
    const map = new Map(working);
    map.set(symbol, { ...base, layers });
    setHist((h) => commitLinked(h, map));
    setNote(`Renamed to ${name.trim()}`);
  };
  /** Duplicate Layers: the layers of the selected parts, or the picked layer; the copies sit just above and are picked. */
  const duplicateSelected = () => {
    if (!base) return;
    const chosen = elIndex != null ? [layerIndex, ...others.map((o) => o.layer)] : [layerIndex];
    const made = duplicateLayers(base.layers, chosen);
    if (!made.copies.length) { setNote("Folders and mask layers are not duplicated: pick a plain layer"); return; }
    const map = new Map(working);
    map.set(symbol, { ...base, layers: made.layers, length: lengthOf(made.layers) });
    setHist((h) => commitLinked(h, map));
    setLayerIndex(made.copies[0]); setElIndex(null); setOthers([]);
    setNote(`Duplicated ${made.copies.length > 1 ? `${made.copies.length} layers` : `layer ${base.layers[chosen[0]].name}`}`);
  };
  const doUndo = () => (sceneHistory ? sceneHistory.undo() : stepHistory(undo));
  const doRedo = () => (sceneHistory ? sceneHistory.redo() : stepHistory(redo));

  // Keys are taken in the capture phase and stopped, so the scene editor behind a dialog never also acts on them (F6, ⌘Z, ⌘C, ⌘V…).
  const embeddedRef = useRef(Boolean(embedded));
  embeddedRef.current = Boolean(embedded);
  const copyRef = useRef<() => void>(() => {});
  const pasteRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      const take = () => { e.preventDefault(); e.stopPropagation(); };
      // In place the timeline panel takes the frame keys on the frames selected in it (F5, F6, F7, ⌥⌘C / X / V, ⌘⇧V, and , / . to step).
      if (embeddedRef.current && (/^F[567]$/.test(e.key) || (mod && e.altKey && /^Key[CXV]$/.test(e.code)) || (mod && e.shiftKey && e.code === "KeyV") || e.key === "," || e.key === ".")) return;
      // In place, ⌘Z is the scene's (it reaches the scene editor); here it is the editor's own.
      if (mod && e.code === "KeyZ") { if (sceneHistory || document.body.dataset.cbPenDraft) return; take(); if (e.shiftKey) doRedo(); else doUndo(); return; }
      if (mod && !e.shiftKey && (e.code === "Digit2" || e.code === "Digit3")) { take(); if (!e.repeat) lockHideRef.current(e.code === "Digit2" ? "lock" : "hide", e.altKey); return; }
      // Direct Selection has points picked: Delete and the arrows are theirs (components/DirectOverlay).
      if (document.body.dataset.cbPoints && (e.key === "Delete" || e.key === "Backspace" || e.key.startsWith("Arrow"))) return;
      // In place, the part menu's shortcuts (as the older pose view had them): ⌘X cut, ⌘F / ⌘B paste in front / back, ⌘↑ / ⌘↓ arrange
      // (⇧: all the way), ⌘D duplicate the layer, ⌘G / ⇧⌘G group / ungroup, H / ⇧H flip.
      if (embeddedRef.current && !e.altKey) {
        const act: PartAction | null = !mod && e.code === "F8" ? "symbol" : mod && e.shiftKey && e.code === "KeyB" ? "breakApart" : mod && e.code === "KeyX" ? "cut"
          : mod && !e.shiftKey && e.code === "KeyF" ? "pasteFront" : mod && !e.shiftKey && e.code === "KeyB" ? "pasteBack"
          : mod && (e.key === "ArrowUp" || e.code === "BracketRight") ? (e.shiftKey ? "toFront" : "forward") : mod && (e.key === "ArrowDown" || e.code === "BracketLeft") ? (e.shiftKey ? "toBack" : "backward")
          : mod && !e.shiftKey && e.code === "KeyD" ? "duplicate" : mod && e.code === "KeyG" ? (e.shiftKey ? "ungroup" : "group")
          : !mod && e.code === "KeyH" ? (e.shiftKey ? "flipV" : "flipH") : null;
        if (act) { take(); partActionRef.current(act); return; }
      }
      // Frames: ⌥⌘C / ⌥⌘X / ⌥⌘V always, ⌘⇧V pastes them back where they were copied from; ⌘C / ⌘V act on frames after a press in the timeline.
      if (mod && e.altKey && e.code === "KeyC") { take(); framesRef.current.copy(false); return; }
      if (mod && e.altKey && e.code === "KeyX") { take(); framesRef.current.copy(true); return; }
      if (mod && e.altKey && e.code === "KeyV") { take(); framesRef.current.paste(false); return; }
      if (mod && e.shiftKey && e.code === "KeyV") { take(); framesRef.current.paste(true); return; }
      if (mod && e.code === "KeyC") { take(); if (focusRef.current === "timeline") framesRef.current.copy(false); else copyRef.current(); return; }
      if (mod && e.code === "KeyV") { take(); if (focusRef.current === "timeline") framesRef.current.paste(false); else pasteRef.current(); return; }
      if (mod && !e.shiftKey && !e.altKey && e.code === "KeyA" && selectAllRef.current()) { take(); return; }
      if (e.key === "Delete" || e.key === "Backspace") { take(); deleteRef.current(); return; }
      // Arrow keys nudge the selected parts one unit (Shift: ten), each press one undo step.
      if (!mod && e.key.startsWith("Arrow") && nudgeRef.current) {
        const step = e.shiftKey ? 10 : 1;
        const by: [number, number] = e.key === "ArrowLeft" ? [-step, 0] : e.key === "ArrowRight" ? [step, 0] : e.key === "ArrowUp" ? [0, -step] : [0, step];
        if (nudgeRef.current(by)) take();
        return;
      }
      if (e.key === "F5") { take(); (e.shiftKey ? commands["remove-frames"] : commands["insert-frame"])(); }
      else if (e.key === "F6") { take(); (e.shiftKey ? commands["clear-keyframe"] : commands["insert-keyframe"])(); }
      else if (e.key === "F7") { take(); commands["blank-keyframe"](); }
      // In place, A is the scene's Open Select (Direct Selection), which works inside the character too.
      else if (!mod && !e.shiftKey && e.key.toLowerCase() === "a") { if (embeddedRef.current) return; take(); togglePointRef.current(); }
      else if (e.key === "," || e.key === ".") { take(); setFrame((f) => Math.max(0, Math.min(playLength - 1, f + (e.key === "," ? -1 : 1)))); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [commands, playLength]);

  // Play: with the timeline head's Loop on it goes on from frame 1 after the last frame, otherwise it stops on the last frame
  // (Play there starts again from frame 1), as on the scene.
  const [timelineHead] = useTimelineHead();
  // Loop playback's frames: those selected on the pose's timeline, else its loop markers, else the whole pose (set further down).
  const loopRef = useRef<{ from: number; to: number } | null>(null);
  useEffect(() => {
    if (!playing) return;
    const range = loopRef.current;
    if (!range) setFrame((f) => (f >= playLength - 1 ? 0 : f));
    else setFrame((f) => (f < range.from || f > range.to ? range.from : f));
    const timer = window.setInterval(() => setFrame((f) => {
      if (loopRef.current) return loopNext(f, 1, loopRef.current);
      if (f + 1 < playLength) return f + 1;
      setPlaying(false);
      return f;
    }), 1000 / fps);
    return () => window.clearInterval(timer);
  }, [playing, playLength, fps]);

  // ---- copy / paste between poses and characters
  const loadedHere = useMemo(() => ({ doc, renderer }), [doc, renderer]);
  /** Where the current level's own space sits inside the pose's: the stepped-into instances' matrices, outermost first. */
  const levelToPose = useMemo(() => stack.slice(1).reduce((acc, level) => mul(acc, level.m), IDENTITY), [stack]);
  /**
   * Direct Selection (A) has paths picked: ⌘C copies just those (Illustrator), a path whole or the runs of its picked segments as
   * open paths, keeping the fill or line they belong to; one new shape, pasted by ⌘V / ⌘F / ⌘B like any copied part.
   */
  const copyPicked = (): boolean => {
    if (drawTool?.mode !== "direct") return false;
    const pieces = directCopyNow();
    if (!pieces) return false;
    const fills: ShapeElement["fills"] = [], strokes: ShapeElement["strokes"] = [];
    let open = 0;
    for (const { drawing, paths } of pieces) {
      const ref = shapeRefOf(drawing.id);
      const owner = ref && deep.shapes.find((entry) => drawing.id.startsWith(entry.prefix));
      if (!ref || !owner) continue;
      open += paths.filter((path) => !path.closed).length;
      if (ref.kind === "f") {
        const style = owner.shape.fills[ref.style]?.style;
        if (style) fills.push({ style, paths: paths.map((path) => cmdsOfDrawPath(path, IDENTITY, true)) });
      } else {
        const own = owner.shape.strokes[ref.style]?.style;
        // The copy is in the open level's units: its weight (and dash lengths) as seen there, scaled by how big the shape is drawn.
        const k = Math.sqrt(Math.abs(owner.m[0] * owner.m[3] - owner.m[1] * owner.m[2])) || 1;
        const style: Stroke | undefined = own && (k === 1 ? own : {
          ...own, w: own.w * k,
          ...(own.line ? { line: Object.fromEntries(Object.entries(own.line).map(([key, v]) => [key, ["dash", "gap", "dash2", "gap2"].includes(key) && typeof v === "number" ? v * k : v])) } : {}),
        });
        if (style) strokes.push({ style, paths: paths.map((path) => cmdsOfDrawPath(path, IDENTITY, false)) });
      }
    }
    if (!fills.length && !strokes.length) return false;
    const fillStyles: Record<number, Fill> = {}, strokeStyles: Record<number, Stroke> = {};
    fills.forEach((f, i) => { fillStyles[i + 1] = f.style; });
    strokes.forEach((st, i) => { strokeStyles[i + 1] = st.style; });
    // The pieces are in this level's space: the copy, like any part copied here, is kept in the pose's.
    const shape: ShapeElement = { k: "shape", m: levelToPose, fills, strokes, fillStyles, strokeStyles };
    const label = open ? `${open} open path${open === 1 ? "" : "s"}` : `${fills.length + strokes.length > 1 ? "the picked paths" : "the picked path"}`;
    copyClip({ flaUrl, docName: doc.name, rootItem: stack[0].item, rootScale: poseScale(doc, stack[0].item), elements: [shape as FlaElement], label, paths: true }, loadedHere);
    setNote(`Copied ${label}: ⌘V pastes on top, ⌘F in front, ⌘B behind`);
    return true;
  };
  const copyPart = useCallback(() => {
    if (copyPicked()) return;
    const chosen = [...(elIndex != null ? [{ layer: layerIndex, el: elIndex }] : []), ...others];
    if (!shown || !chosen.length) { setNote("Click a part on the stage first, then copy"); return; }
    // Bottom-most layer first, and within a layer in stacking order, so the copy stacks as it did.
    const picked = chosen.sort((a, b) => b.layer - a.layer || a.el - b.el).flatMap((c) => { const part = shown.layers[c.layer] && resolveElements(shown.layers[c.layer], frame)[c.el]; return part ? [part] : []; });
    if (!picked.length) return;
    const elements = picked.map((p) => ({ ...p, m: mul(levelToPose, p.m) }) as FlaElement);
    const label = picked.length > 1 ? `${picked.length} parts` : picked[0].k === "instance" ? short(picked[0].item) : picked[0].k;
    copyClip({ flaUrl, docName: doc.name, rootItem: stack[0].item, rootScale: poseScale(doc, stack[0].item), elements, label }, loadedHere);
    setNote(`Copied ${label} from ${doc.name}`);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, elIndex, others, layerIndex, frame, levelToPose, flaUrl, doc, stack, loadedHere, drawTool, deep]);
  const pastePart = useCallback(async (place: "above" | "front" | "back" = "front") => {
    const found = readClip();
    if (!found || !base) { setNote("Nothing copied yet: select a part, then copy it (⌘C)"); return; }
    try {
      setNote("Pasting…");
      const source = found.source ?? (found.clip.flaUrl ? await loadNativeDoc(found.clip.flaUrl) : null);
      if (!source) { setNote("The copied part's character is no longer available: copy it again"); return; }
      const pasted = await importElements(source, found.clip.elements, loadedHere);
      // Sized to look the same on the stage as it did where it came from, and placed in this level's space.
      const f = found.clip.rootScale / poseScale(doc, stack[0].item);
      const toLevel = mul(invert(levelToPose), [f, 0, 0, f, 0, 0]);
      const elements = pasted.map((el) => ({ ...el, m: mul(toLevel, el.m) }) as FlaElement);
      const first = pasted[0];
      // Illustrator: onto the picked layer, in its keyframe here: ⌘V on top, ⌘F just in front of the picked parts, ⌘B just behind them.
      // Paths picked with Direct Selection (A) on this level: their layer, and in front of / behind them.
      // (A path inside a part counts as that part, on the layer it is on.)
      const picks = drawTool?.mode === "direct" && elIndex == null ? directIds.map(shapeRefOf).flatMap((r) => {
        if (!r) return [];
        if (r.ctx === -1) return [r];
        const top = deep.parts[r.ctx]?.top;
        return top ? [{ ...r, ctx: -1, layer: top.layer, el: top.el }] : [];
      }) : [];
      const hostAt = picks.length ? picks[0].layer : layerIndex;
      const host = base.layers[hostAt];
      if (host && host.type !== "folder" && !host.locked && !host.off && !holdsSound(host)) {
        const mine = picks.length ? picks.filter((r) => r.layer === hostAt).map((r) => r.el) : [...(elIndex != null ? [elIndex] : []), ...others.filter((o) => o.layer === layerIndex).map((o) => o.el)];
        const count = resolveElements(host, frame).length;
        const at = place === "front" && mine.length ? Math.max(...mine) + 1 : place === "back" && mine.length ? Math.min(...mine) : count;
        const next = setKeyElements(host, frame, (els) => [...els.slice(0, at), ...elements, ...els.slice(at)]);
        const layersNow = base.layers.map((l, i) => (i === hostAt ? next : l));
        const mapNow = new Map(working);
        mapNow.set(symbol, { ...base, layers: layersNow, length: lengthOf(layersNow) });
        setHist((h) => commitLinked(h, mapNow));
        if (picks.length || (found.clip.paths && drawTool?.mode === "direct")) {
          // The pasted paths become the Direct Selection (Illustrator).
          setLayerIndex(hostAt);
          const pastedIds = elements.flatMap((el, j) => (el.k !== "shape" ? [] : [
            ...el.fills.flatMap((f, si) => f.paths.map((_, pi) => `nshape:${hostAt}:${at + j}:f:${si}:${pi}`)),
            ...el.strokes.flatMap((st, si) => st.paths.map((_, pi) => `nshape:${hostAt}:${at + j}:s:${si}:${pi}`)),
          ]));
          pickAllPointsOf(pastedIds);
          setDirectIds(pastedIds);
          setElIndex(null); setOthers([]);
          setNote(`Pasted ${found.clip.label} ${place === "front" ? "in front" : place === "back" ? "behind" : "on top"} on layer ${host.name}`);
          return;
        }
        setElIndex(at); setOthers(elements.slice(1).map((_, i) => ({ layer: hostAt, el: at + 1 + i })));
        setNote(`Pasted ${pasted.length > 1 ? `${pasted.length} parts` : "the part"} from ${found.clip.docName} onto layer ${host.name}`);
        return;
      }
      // No layer that can take it picked: a new layer on top, holding the part for the whole timeline. Layers that point at another layer (masks, folders) shift down with it.
      const name = pasted.length > 1 ? `Pasted ${pasted.length} parts` : `Pasted ${first.k === "instance" ? short(first.item).replace(/^Pasted from [^/]*\//, "") : first.k}`;
      const layer: Layer = { name, fileName: "", type: "normal", parent: null, hidden: false, frames: [{ i: 0, d: Math.max(1, base.length), elements }] };
      // ⌘V above the picked layer (as the older pose view), ⌘F in front of everything, ⌘B behind everything.
      const at = place === "front" ? 0 : place === "back" ? base.layers.length : Math.max(0, Math.min(base.layers.length, layerIndex));
      const layers = insertLayer(base.layers, at, layer);
      const map = new Map(working);
      map.set(symbol, { ...base, layers, length: lengthOf(layers) });
      setHist((h) => commitLinked(h, map));
      setLayerIndex(at); setElIndex(0); setOthers([]); setFrame(0); setRange([0, 0]);
      setNote(`${name} from ${found.clip.docName} as a new layer${holdsSound(host) ? " (the Audio layer holds only sound)" : ""}`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not paste");
    }
  }, [base, working, symbol, doc, stack, levelToPose, loadedHere, layerIndex, elIndex, others, frame, drawTool, directIds, deep]);
  /** Swap: the selected part's symbol becomes the copied part (same place, same animation) on every keyframe of its layer. */
  const swapPart = useCallback(async () => {
    const found = readClip();
    if (!found || !base) { setNote("Copy the part to swap in first (⌘C), then select the part to replace"); return; }
    const target = elIndex != null ? base.layers[layerIndex] && resolveElements(base.layers[layerIndex], frame)[elIndex] : null;
    if (!target || target.k !== "instance") { setNote("Click the part to replace on the stage first"); return; }
    const clip = found.clip.elements;
    if (clip.length !== 1 || clip[0].k !== "instance") { setNote("Swap needs one copied part that is a symbol: copy a single part"); return; }
    try {
      setNote("Swapping…");
      const source = found.source ?? (found.clip.flaUrl ? await loadNativeDoc(found.clip.flaUrl) : null);
      if (!source) { setNote("The copied part's character is no longer available: copy it again"); return; }
      const [incoming] = await importElements(source, clip, loadedHere);
      if (incoming.k !== "instance") return;
      if (incoming.item === target.item) { setNote("That part is already in place"); return; }
      const scale = found.clip.rootScale / poseScale(doc, stack[0].item);
      const layers = base.layers.map((l, i) => (i === layerIndex ? levelLinked(swapSymbol(l, target.item, incoming, scale, true), frame, elIndex!, fileLayerAt(i)) : l));
      const map = new Map(working);
      map.set(symbol, { ...base, layers, length: lengthOf(layers) });
      setHist((h) => commitLinked(h, map));
      setNote(`Swapped ${short(target.item)} for ${short(incoming.item).replace(/^Pasted from [^/]*\//, "")} on layer ${base.layers[layerIndex].name}`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not swap");
    }
  }, [base, working, symbol, doc, stack, elIndex, layerIndex, frame, loadedHere]);
  // ---- Swap (Swap.svg): the picked part, by its Auto rig name, for the same part of another pose or of another character (lib/swapParts).
  const [swapOpen, setSwapOpen] = useState<{ symbol: string; layer: number; el: number; item: string; name: string; arm?: { want: ArmWant; need: ArmWant } } | null>(null);
  const [armCards, setArmCards] = useState<{ cards: ArmCard[]; busy: boolean }>({ cards: [], busy: false });
  /** The picked arm parts' "From other Characters", and those of the one clicked there (shown instead of the own ones). */
  const [armOthers, setArmOthers] = useState<{ cards: ArmCard[]; busy: boolean }>({ cards: [], busy: false });
  const [armBrowse, setArmBrowse] = useState<{ characterId: string; cards: ArmCard[]; busy: boolean } | null>(null);
  const [swapCards, setSwapCards] = useState<{ own: SwapCard[]; others: SwapCard[]; busy: boolean }>({ own: [], others: [], busy: false });
  const swapRun = useRef(0);
  // A card of "From other Characters" clicked: that character's matching parts, shown in the upper section instead of the own ones.
  const [swapBrowse, setSwapBrowse] = useState<{ characterId: string; cards: SwapCard[]; busy: boolean } | null>(null);
  const swapBrowseRun = useRef(0);
  const swapWanted = useRef<SwapWanted | null>(null);
  const swapTimelineOf = (item: string) => working.get(item) ?? doc.symbols.get(item)?.timeline;
  /** The open pose's name for `back` views, and its rig names. */
  const armNames = () => rig?.names ?? swap?.namesFor(swap.character.id, swap.actionId) ?? {};
  const backView = () => isBackView(swap?.character.actions.find((action) => action.id === swap.actionId)?.actionName || "");
  // The open pose's arms on the frame shown (kept until the pose, the frame or what is picked changes: they are asked for on every draw).
  const armsKept = useRef<{ key: unknown[]; arms: PoseArms } | null>(null);
  const armsNow = (picks: Sel[] = []): PoseArms => {
    const names = armNames(), back = backView(), key = [working, doc, stack[0].item, frame, back, JSON.stringify(names), JSON.stringify(picks.map(({ layer, el }) => [layer, el]))];
    const kept = armsKept.current;
    if (kept && kept.key.every((value, i) => value === key[i])) return kept.arms;
    const arms = findArms(swapTimelineOf, stack[0].item, names, (element) => ownBoxCached(renderer, element), { frame, back, picks });
    armsKept.current = { key, arms };
    return arms;
  };
  const armParts = (arms: PoseArms, side: Side): ArmPart[] => { const arm = arms[side], timeline = swapTimelineOf(stack[0].item); return arm && timeline ? armPartsAt(arm, timeline, frame) : []; };
  /**
   * The arm parts picked (of the pose itself): what is picked is what is swapped, the forearm and hand, a whole arm, both hands… What else is
   * picked with them (a box drawn round an arm often catches the body behind it) is left out. `need`: all that those arms have on this frame.
   */
  const pickedArms = (): { want: ArmWant; need: ArmWant; parts: ArmPart[] } => {
    const want: ArmWant = {}, need: ArmWant = {}, found: ArmPart[] = [];
    if (!swap || symbol !== stack[0].item || elIndex == null) return { want, need, parts: found };
    const picks = selected(), arms = armsNow(picks);
    for (const side of ["Left", "Right"] as Side[]) {
      const parts = armParts(arms, side), mine = parts.filter((part) => picks.some((sel) => sel.layer === part.layer && sel.el === part.el));
      if (!mine.length) continue;
      want[side] = mine.map((part) => part.role); need[side] = parts.map((part) => part.role); found.push(...mine);
    }
    return { want, need, parts: found };
  };
  /** The Swap panel: for the part picked, or for the arm parts picked together. */
  const openSwap = () => {
    const layerAt = layerIndex, elAt = elIndex;
    if (!swap || !base || elAt == null) return;
    const layer = base.layers[layerAt], el = layer && resolveElements(layer, frame)[elAt];
    if (!el || el.k !== "instance") { say("Swap works on a symbol: pick a head, a hand… on the stage"); return; }
    const names = rig?.names ?? swap.namesFor(swap.character.id, swap.actionId);
    const name = partNameOf(swapTimelineOf, stack[0].item, names, symbol, base.layers, layerAt, elAt, el.item);
    // The part it sits in, by name ("Head" for a face inside the head): a look-alike in a part of that name is preferred.
    const parentName = symbol === stack[0].item ? "" : namesOfPose(swapTimelineOf, stack[0].item, names).items.get(symbol) || "";
    const { want, need, parts } = pickedArms();
    if (parts.length > 1) {
      const run = ++swapRun.current, live = () => swapRun.current === run;
      swapBrowseRun.current += 1;
      setSwapBrowse(null);
      setSwapOpen({ symbol, layer: layerAt, el: elAt, item: el.item, name: wantName(want), arm: { want, need } });
      setArmCards({ cards: [], busy: true });
      setArmOthers({ cards: [], busy: true });
      setArmBrowse(null);
      void findArmSwaps(swap, swap.character, want, need, { actionId: swap.actionId, items: parts.map((part) => part.item) }, (cards, busy) => setArmCards({ cards, busy }), () => !live()).catch((error: unknown) => {
        if (!live()) return;
        setArmCards((now) => ({ ...now, busy: false }));
        say(`Swap could not look through the poses: ${error instanceof Error ? error.message : "no connection"}`);
      }).then(() => (live() ? findOtherArms(swap, want, need, (cards, busy) => setArmOthers({ cards, busy }), () => !live()) : undefined)).catch((error: unknown) => {
        if (!live()) return;
        setArmOthers((now) => ({ ...now, busy: false }));
        say(`Swap could not look through the other characters: ${error instanceof Error ? error.message : "no connection"}`);
      });
      return;
    }
    renderer.overrides.clear();
    for (const [item, timeline] of working) renderer.overrides.set(item, timeline);
    const look = signatureOf(renderer, el);
    const size = relativeSize(renderer, doc, stack[0].item, symbol, el, true);
    const run = ++swapRun.current;
    swapBrowseRun.current += 1;
    setSwapBrowse(null);
    setSwapOpen({ symbol, layer: layerAt, el: elAt, item: el.item, name });
    setSwapCards({ own: [], others: [], busy: true });
    const wanted: SwapWanted = { name, parent: parentName, current: el.item, look, size, inside: partsInside(swapTimelineOf, el.item), container: containerOf(renderer, doc, swapTimelineOf, stack[0].item, symbol, true) };
    swapWanted.current = wanted;
    void findSwaps({ ...swap, ownDoc: doc }, wanted, (cards) => setSwapCards(cards), () => swapRun.current !== run).catch((error: unknown) => {
      if (swapRun.current !== run) return;
      setSwapCards((now) => ({ ...now, busy: false }));
      say(`Swap could not look through the characters: ${error instanceof Error ? error.message : "no connection"}`);
    });
  };
  const closeSwap = () => { swapRun.current += 1; swapBrowseRun.current += 1; setSwapBrowse(null); setArmBrowse(null); setSwapOpen(null); };
  /** The upper section shows `characterId`'s matching parts (null: the character's own again). */
  const browseSwap = (characterId: string | null) => {
    const run = ++swapBrowseRun.current;
    const wanted = swapWanted.current;
    if (!characterId || !swap || !wanted) { setSwapBrowse(null); return; }
    setSwapBrowse({ characterId, cards: [], busy: true });
    const live = () => swapBrowseRun.current === run;
    void findCharacterSwaps({ ...swap, ownDoc: doc }, wanted, characterId, (cards, busy) => setSwapBrowse({ characterId, cards, busy }), () => !live()).catch((error: unknown) => {
      if (!live()) return;
      setSwapBrowse((now) => (now ? { ...now, busy: false } : now));
      say(`Swap could not look through that character: ${error instanceof Error ? error.message : "no connection"}`);
    });
  };
  /** The same for arm parts picked together: that character's poses with them. */
  const browseArms = (characterId: string | null) => {
    const run = ++swapBrowseRun.current, live = () => swapBrowseRun.current === run;
    const other = swap?.characters.find((one) => one.id === characterId), arm = swapOpen?.arm;
    if (!other || !swap || !arm) { setArmBrowse(null); return; }
    setArmBrowse({ characterId: other.id, cards: [], busy: true });
    void findArmSwaps(swap, other, arm.want, arm.need, null, (cards, busy) => setArmBrowse({ characterId: other.id, cards, busy }), () => !live()).catch((error: unknown) => {
      if (!live()) return;
      setArmBrowse((now) => (now ? { ...now, busy: false } : now));
      say(`Swap could not look through that character: ${error instanceof Error ? error.message : "no connection"}`);
    });
  };
  // Another part picked (or none, or another level): the panel was for the one before.
  useEffect(() => {
    if (swapOpen && (swapOpen.symbol !== symbol || swapOpen.layer !== layerIndex || swapOpen.el !== elIndex)) closeSwap();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, layerIndex, elIndex]);
  // Undo / Redo with the panel open (or anything else that changes the part in place): the cards are worked out again for the part now there.
  const swapItemNow = swapOpen && swapOpen.symbol === symbol && base ? (() => { const el = base.layers[swapOpen.layer] && resolveElements(base.layers[swapOpen.layer], frame)[swapOpen.el]; return el?.k === "instance" ? el.item : null; })() : null;
  useEffect(() => {
    if (swapOpen && swapItemNow && swapItemNow !== swapOpen.item) openSwap();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swapItemNow]);
  // A part picked as well, or let go, with the panel open: it shows what is picked now.
  const picksKey = elIndex == null ? "" : `${symbol}\n${JSON.stringify([[layerIndex, elIndex], ...others.map((sel) => [sel.layer, sel.el])])}`;
  useEffect(() => {
    if (!swapOpen || !picksKey) return;
    const { want, parts } = pickedArms(), was = swapOpen.arm ? wantKey(swapOpen.arm.want) : "";
    if (parts.length > 1 ? wantKey(want) !== was : was && swapOpen.layer === layerIndex && swapOpen.el === elIndex) openSwap();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picksKey]);
  const doSwap = async (card: SwapCard, { animation, sync, colours }: SwapChoices) => {
    const still = !animation;
    const pick = card.pick, at = swapOpen;
    if (!pick || !at || !base || at.symbol !== symbol) return;
    const layer = base.layers[at.layer], target = layer && resolveElements(layer, frame)[at.el];
    if (!target || target.k !== "instance" || target.item !== at.item) { say("The part to swap is no longer picked: pick it again"); closeSwap(); return; }
    if (layer.locked) { say(`Layer ${layer.name} is locked: unlock it to swap its part`); return; }
    try {
      say("Swapping…");
      const [copied] = await importElements(pick.source, [pick.element], loadedHere);
      if (copied?.k !== "instance") return;
      let incoming = copied, matched = false;
      if (colours) {
        // Match color against main: the copy in the colours of the part it replaces, as the open pose has both now (its unsaved edits too).
        const names = rig?.names ?? swap?.namesFor(swap.character.id, swap.actionId) ?? {};
        const theirs = (item: string) => pick.source.doc.symbols.get(item)?.timeline;
        const words = partWords(theirs, pick.poseItem, pick.names);
        const match = colourMatch({ element: pick.element, timelineOf: theirs, nameOf: words }, { element: target, timelineOf: swapTimelineOf, nameOf: partWords(swapTimelineOf, stack[0].item, names) });
        // One copy for each part and set of colours: the same swap made again uses it again.
        const inHand = [...working].filter(([item]) => item !== symbol).map(([item, timeline]) => (doc.symbols.get(item)?.timeline === timeline ? "" : item + JSON.stringify(timeline))).join("");
        const stamp = shortHash(JSON.stringify([copied.item, [...match.fill], [...match.stroke]]) + inHand);
        const made = recolouredCopies(copied.item, (item) => doc.symbols.get(item), swapTimelineOf, match, (item) => `Matched ${stamp}/${item}`);
        if (made) {
          await registerLibrary(loadedHere, { symbols: made.symbols, bitmaps: {}, brushes: {} });
          incoming = { ...copied, item: made.item };
          matched = true;
        }
      }
      const own = localBoxOf(layer, { layer: at.layer, el: at.el });
      const size = sizeOf(pick, { doc, poseItem: stack[0].item, level: symbol, ref: target.m, box: own ? { x: own.x0, y: own.y0, w: own.x1 - own.x0, h: own.y1 - own.y0 } : null });
      // A head meets the neck at its chin: the bottom middles of the two drawings are put together; other parts by their transformation points.
      const chin = alignsByChin(at.name) && own;
      const fit = chin
        ? fitMatrix(target.m, [(own.x0 + own.x1) / 2, own.y1], { ...incoming, m: pick.element.m }, size, [pick.box.x + pick.box.w / 2, pick.box.y + pick.box.h])
        : fitMatrix(target.m, target.pivot, { ...incoming, m: pick.element.m }, size);
      const layers = base.layers.map((l, i) => (i === at.layer ? levelLinked(swapSymbolFit(l, target.item, incoming, fit, true, still, sync), frame, at.el, fileLayerAt(i)) : l));
      const map = new Map(working);
      map.set(symbol, { ...base, layers, length: lengthOf(layers) });
      setHist((h) => commitLinked(h, map));
      closeSwap();
      say(`Swapped the ${at.name} for the one of ${card.title ? `${card.label} (${card.title})` : card.label} on layer ${layer.name}, on every keyframe${still ? ", without its animation" : ""}${matched ? ", in the colours of the part it replaces" : ""} (⌘Z undoes it)`);
    } catch (error) {
      say(error instanceof Error ? `Could not swap: ${error.message}` : "Could not swap");
    }
  };
  /**
   * The arm parts picked: each takes the picked pose's drawing. With Animation its movement too, from the frame shown (the pose made longer
   * if the movement is); without it the pose keeps its own movement.
   */
  const doArmSwap = (card: ArmCard, { animation, colours }: SwapChoices) => {
    if (card.pick && swapOpen?.arm && swapOpen.symbol === symbol) void putArm(card, swapOpen.arm.want, animation, colours);
  };
  /**
   * Another character's arm in this one's colours. `elements`: as its own file has them; `copies`: the same, brought into this file. Answers
   * the copies with recoloured symbols in place (the originals stay as they are, as for a part: doSwap).
   */
  const armInOwnColours = async (elements: FlaElement[], copies: FlaElement[], source: FlaDocument, theirs: ArmPart[], ours: ArmPart[]): Promise<FlaElement[]> => {
    const noName = () => "", itemsOf = (list: FlaElement[]) => [...new Set(list.flatMap((el) => (el.k === "instance" ? [el.item] : [])))];
    const match = armColourMatch(theirs.map(({ element }) => ({ element, timelineOf: (item: string) => source.symbols.get(item)?.timeline, nameOf: noName })),
      ours.map(({ element }) => ({ element, timelineOf: swapTimelineOf, nameOf: noName })), elements, brushesOfElements(source, elements).map((id) => source.brushes[id]?.svg || ""));
    if (!match.fill.size && !match.stroke.size) return copies;
    // One copy for each symbol and set of colours: the same arm swapped in again uses it again.
    const inHand = [...working].filter(([item]) => item !== symbol).map(([item, timeline]) => (doc.symbols.get(item)?.timeline === timeline ? "" : item + JSON.stringify(timeline))).join("");
    const stamp = shortHash(JSON.stringify([[...match.fill], [...match.stroke]]) + inHand), renamed = new Map<string, string>(), symbols: Record<string, LibrarySymbol> = {};
    // (A hand can be an art brush: the whole drawing stretched along a line.)
    const brushes: Record<string, Brush> = {}, rebrushed = new Map<string, string>();
    for (const id of brushesOfElements(doc, copies)) {
      const brush = doc.brushes[id], svg = brush && recolouredBrush(brush.svg, match);
      if (brush && svg !== brush.svg) { brushes[`Matched ${stamp}/${id}`] = { ...brush, svg: svg! }; rebrushed.set(id, `Matched ${stamp}/${id}`); }
    }
    for (const item of itemsOf(copies)) {
      const made = recolouredCopies(item, (one) => doc.symbols.get(one), swapTimelineOf, match, (one) => `Matched ${stamp}/${one}`, rebrushed);
      if (made) { renamed.set(item, made.item); Object.assign(symbols, made.symbols); }
    }
    await registerLibrary(loadedHere, { symbols, bitmaps: {}, brushes });
    const painter = painterOf(match, rebrushed);
    return copies.map((el) => (el.k === "instance" && renamed.has(el.item) ? { ...el, item: renamed.get(el.item)! } : el.k === "shape" ? painter.shape(el) : el));
  };
  /** Answers whether it was done (the reason not is said). */
  const putArm = async (card: ArmCard, want: ArmWant, animation: boolean, colours: boolean): Promise<boolean> => {
    const pick = card.pick, name = wantName(want), sides = (["Left", "Right"] as Side[]).filter((side) => wantedRoles(want, side).length);
    if (!pick || !base || !swap || symbol !== stack[0].item) return false;
    const other = card.characterId === swap.character.id ? null : swap.characters.find((one) => one.id === card.characterId);
    const first = armsNow(selected()), from = pick.source.doc.symbols.get(pick.poseItem)?.timeline;
    if (!from) return false;
    for (const side of sides) {
      const arm = first[side], here = armParts(first, side);
      if (!arm || !pick.arms[side] || !wantedRoles(want, side).every((role) => here.some((part) => part.role === role))) { say(`${name}: not all there on this frame, go to a frame that shows it`); return false; }
      const locked = (animation ? layersOf(arm, frame) : layersOf(arm)).find((index) => base.layers[index].locked);
      if (locked != null) { say(`Layer ${base.layers[locked].name} is locked: unlock it to swap the arm`); return false; }
    }
    try {
      say("Swapping…");
      // Another character's arm reaches as far as this one's own do.
      const [ours, theirs] = other ? await Promise.all([swap.character, other].map((one) => armReach(one, swap.namesFor))) : [null, null];
      let timeline: Timeline = base, arms = first;
      for (const side of sides) {
        const roles = wantedRoles(want, side), theirParts = pick.parts[side]!;
        // (All of the arm that both poses have: a part is sized, turned and coloured by the whole arm.)
        const now = armPartsAt(arms[side]!, timeline, frame).filter((part) => theirParts.some((their) => their.role === part.role));
        const sources = now.map((part) => theirParts.find((their) => their.role === part.role)!);
        const T = armTransform({ doc: pick.source.doc, poseItem: pick.poseItem, arm: sources }, { doc, poseItem: stack[0].item, arm: now }, ours && theirs ? ours / theirs : 1);
        if (other && roles.includes("Shoulder")) T[5] += T[0] * shoulderTop(sources, (element) => ownBoxCached(pick.source.renderer, element)) - shoulderTop(now, (element) => ownBoxCached(renderer, element));
        const bring = async (elements: FlaElement[]) => {
          const copies = await importElements(pick.source, elements, loadedHere);
          return other && colours ? armInOwnColours(elements, copies, pick.source.doc, sources, now) : copies;
        };
        if (animation) {
          // Every drawing the movement uses, brought into this character's file in one go.
          const strips = movementOf(from, pick.arms[side]!, pick.arms).filter((strip) => roles.includes(strip.tie));
          const copies = await bring(strips.flatMap((strip) => strip.keys.flatMap((key) => key.elements)));
          let next = 0;
          const brought = strips.map((strip) => ({ ...strip, keys: strip.keys.map((key) => ({ ...key, elements: key.elements.map(() => copies[next++]) })) }));
          timeline = swapArmParts(timeline, arms, side, roles, brought, { timeline: from, arms: pick.arms, length: pick.length }, { frame, T });
        } else {
          const copies = await bring(sources.map((source) => source.element));
          const layers = markArms(timeline, arms).layers.slice(), levelled = new Set<number>();
          for (const { part, layer, el, item, frame: at, was, placed } of refitAll(timeline, arms[side]!, now, sources, T[0], frame)) {
            const incoming = copies[part];
            if (incoming.k !== "instance" || !roles.includes(sources[part].role)) continue;
            // (On the right of the old placement, so every keyframe's move and turn still apply.)
            layers[layer] = swapSymbolFit(layers[layer], item, incoming, mul(invert(was), placed), true, false, false);
            if (!levelled.has(layer)) { levelled.add(layer); layers[layer] = levelLinked(layers[layer], at, el, fileLayerAt(layer)); }
          }
          timeline = { ...timeline, layers, length: lengthOf(layers) };
        }
        // The swap marked what is what: the other side, and what is picked now, are read from there.
        arms = markedArms(timeline) ?? arms;
      }
      const picked: Sel[] = sides.flatMap((side) => armPartsAt(arms[side]!, timeline, frame).filter((part) => wantedRoles(want, side).includes(part.role)).map((part) => ({ layer: part.layer, el: part.el })));
      const map = new Map(working);
      map.set(symbol, timeline);
      const longer = timeline.length - lengthOf(base.layers);
      if (longer > 0) onPoseLonger?.(longer);
      setHist((h) => (animation ? commit(h, map) : commitLinked(h, map)));
      closeSwap();
      if (picked.length) { setLayerIndex(picked[0].layer); setElIndex(picked[0].el); setOthers(picked.slice(1)); }
      say(`${name} swapped, from ${card.label}${other ? ` (${other.name})` : ""}${animation ? `, moving from frame ${frame + 1}${longer > 0 ? `; the pose is ${longer} frames longer` : ""}` : ", keeping its movement"} (⌘Z undoes it)`);
      return true;
    } catch (error) {
      say(error instanceof Error ? `Could not swap: ${error.message}` : "Could not swap");
      return false;
    }
  };
  // ---- the Library's Movements, put on the open pose from the frame shown: the arm parts picked on the stage, as every pose of this character
  // and then of the others moves them; nothing picked: both whole arms.
  const movementList = useRef<ArmMovement[]>([]);
  const putMovement = async (id: string): Promise<boolean> => {
    const movement = movementList.current.find((one) => one.key === id);
    if (!movement) return false;
    if (rigging) { say("Leave Auto rig first, then use a movement"); return false; }
    if (symbol !== stack[0].item) { say("Step back out to the pose first: a movement goes on the pose's own arm"); return false; }
    return putArm(movement, movement.want, true, matchColoursTicked());
  };
  const putMovementRef = useRef(putMovement);
  putMovementRef.current = putMovement;
  const swapNow = useRef(swap);
  swapNow.current = swap;
  /** Changes with the character, its poses and the names of their parts: the movements are looked up again. */
  const movementsKey = useMemo(() => {
    return swap ? JSON.stringify([swap.character, ...swap.characters.filter((one) => one.id !== swap.character.id)].map((one) => [one.id, one.name, one.actions.map((action) => [action.id, action.actionName, action.assetUrl, swap.namesFor(one.id, action.id)])])) : "";
  }, [swap?.character, swap?.characters, rig?.names]); // eslint-disable-line react-hooks/exhaustive-deps

  // (A moment later: parts are picked one after another, and the arms are looked for on each pick.)
  const [libWant, setLibWant] = useState<{ want: ArmWant; need: ArmWant } | null>(null);
  useEffect(() => {
    if (!embedded || !movementsKey) return;
    const timer = setTimeout(() => {
      const { want, need } = pickedArms(), next = wantCount(want) ? { want, need } : null;
      setLibWant((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    }, picksKey ? 150 : 0);
    return () => clearTimeout(timer);
  }, [picksKey, movementsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const armPanelCards = (list: ArmCard[], others = false): SwapPanelCard[] => list.map((card) => ({ key: card.key, label: card.label, thumb: card.thumb, note: card.note, current: card.current, player: card.player, title: `${card.label} — ${card.character}`,
    ...(others ? { characterId: card.characterId, disabled: !card.pick, title: card.pick ? `${card.label}: click to see its parts above` : `${card.label}: no matching part` } : {}) }));
  const swapPanelCards = (list: SwapCard[], others = false): SwapPanelCard[] => list.map((card) => ({ key: card.key, label: card.label, thumb: card.thumb, note: card.note, current: card.current, player: card.player, title: card.title ? `${card.label} — ${card.title}` : `${card.label} — ${card.character}`,
    ...(others ? { characterId: card.characterId, disabled: !card.characterId, title: card.characterId ? `${card.label}: click to see its parts above` : `${card.label}: no matching part` } : {}) }));
  copyRef.current = copyPart;
  pasteRef.current = () => void pastePart(embedded ? "above" : "front");

  // ---- new layer from the library: a symbol of this file, a picture of the Backgrounds / FX libraries, or a picture file (Animate: drag from the Library)
  const [libMenu, setLibMenu] = useState<{ x: number; y: number } | null>(null);
  const [libFilter, setLibFilter] = useState("");
  /** The new layer goes above the picked layer, holds the element for the whole timeline, and is selected. One undo step. */
  // Several at once: a layer each (the last one on top), all selected.
  const addLayersWith = (items: { el: FlaElement; name: string }[], above?: number) => {
    if (!base || !items.length) return;
    const at = Math.max(0, Math.min(base.layers.length, above ?? layerIndex));
    const layers = items.reduce((list, { el, name }) => insertLayer(list, at, { name, fileName: "", type: "normal", parent: null, hidden: false, frames: [{ i: 0, d: Math.max(1, base.length), elements: [el] }] }), base.layers);
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    setLayerIndex(at); setElIndex(0); setOthers(items.slice(1).map((_, i) => ({ layer: at + 1 + i, el: 0 })));
    setNote(items.length === 1 ? `New layer ${items[0].name}` : `${items.length} new layers`);
  };
  const addLayerWith = useCallback((el: FlaElement, name: string, above?: number) => addLayersWith([{ el, name }], above), [base, working, symbol, layerIndex]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What the stage shows, in this level's own space (its middle and size): where a new layer's artwork goes. Set once the view is known. */
  const shownAreaRef = useRef<() => { c: [number, number]; w: number; h: number }>(() => ({ c: [0, 0], w: 500, h: 900 }));
  const viewCentre = (): [number, number] => shownAreaRef.current().c;
  const addSymbolLayer = useCallback((item: string, above?: number) => {
    const symbolInfo = doc.symbols.get(item);
    if (!symbolInfo) return;
    renderer.overrides.clear();
    for (const [name, t] of working) renderer.overrides.set(name, t);
    const box = inkBox((ctx) => renderer.drawSymbol(ctx, item, 0));
    const middle: [number, number] = box ? [box.x + box.w / 2, box.y + box.h / 2] : [0, 0];
    const [cx, cy] = viewCentre();
    // Centred on the stage, turning about its own middle.
    const el: FlaElement = { k: "instance", item, symbolType: symbolInfo.type, m: [1, 0, 0, 1, cx - middle[0], cy - middle[1]], pivot: middle, loop: "loop", first: 0 };
    addLayerWith(el, readable(item), above);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, renderer, working, addLayerWith, view]);
  const addPictureLayer = useCallback(async (picture: { url?: string; file?: File; name: string }, above?: number) => {
    try {
      setNote("Adding the picture…");
      let url = picture.url, bytes: Uint8Array | undefined;
      if (picture.file) {
        if (!picture.file.type.startsWith("image/")) { setNote("Pick a picture file"); return; }
        const [allowed] = acceptPictures ? await acceptPictures([picture.file]) : [picture.file];
        if (!allowed) { setNote(""); return; }
        const { file } = await pixelPicture(allowed);
        if (uploadPicture) url = await uploadPicture(file); else bytes = new Uint8Array(await file.arrayBuffer());
      }
      const added = await addPicture({ doc, renderer }, { url, bytes, name: picture.name.replace(/\.[a-z0-9]+$/i, "") });
      // Fitted into 40% of what the stage shows (never enlarged), centred.
      const [cx, cy] = viewCentre();
      const area = shownAreaRef.current();
      const k = Math.min(1, (area.w * 0.4) / Math.max(1, added.width), (area.h * 0.4) / Math.max(1, added.height));
      addLayerWith({ k: "bitmap", item: added.item, m: [k, 0, 0, k, cx - (added.width * k) / 2, cy - (added.height * k) / 2] }, picture.name.replace(/\.[a-z0-9]+$/i, "") || "Picture", above);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not add the picture");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, renderer, uploadPicture, acceptPictures, addLayerWith, view]);
  /** A library symbol drawn small, framed on its ink (the Library panel's previews). */
  const drawLibraryPreview = useCallback((item: string, target: HTMLCanvasElement) => {
    const ctx = target.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, target.width, target.height);
    const box = inkBox((scratch) => renderer.drawSymbol(scratch as unknown as CanvasRenderingContext2D, item, 0));
    if (!box || box.w <= 0 || box.h <= 0) return;
    const s = Math.min(target.width / box.w, target.height / box.h) * 0.9;
    ctx.setTransform(s, 0, 0, s, target.width / 2 - (box.x + box.w / 2) * s, target.height / 2 - (box.y + box.h / 2) * s);
    renderer.drawSymbol(ctx, item, 0);
  }, [renderer]);
  // The symbol list changes only when a symbol is added or removed: keyed by the names, not by every edit.
  const libraryKey = [...doc.symbols.keys()].join("\n");
  const libraryNames = useMemo(() => libraryKey.split("\n").filter(Boolean).sort((a, b) => readable(a).localeCompare(readable(b))), [libraryKey]);

  // ---- The Library (⌘L) inside the character: its own library for this pose (lib/native/libraryOps), Animate's way.
  // The panel gets a model that changes only when the list does (not on every pan, zoom or edit: each send re-renders the whole editor);
  // its actions go through a ref, so they always work on the latest timelines.
  const libState = libraryStateOf(working);
  const poseItem = stack[0].item, rigEnding = rig?.ending || "", rigNames = rig?.names;
  // Auto rig: the symbols the pose uses; those it does not use can be taken out of its Library (kept with the character, for this pose).
  const poseUses = useMemo(() => usedByPose((item) => working.get(item) ?? doc.symbols.get(item)?.timeline, poseItem), [working, doc, poseItem]);
  // Symbols left out at Import .fla are not listed (unless the pose has come to use one).
  const removedKey = libraryRemoved?.names.join("\n") || "";
  const libItems = useMemo(() => {
    const all = libraryItems(doc, working);
    if (!removedKey) return all;
    const gone = new Set(removedKey.split("\n"));
    return all.filter((id) => !gone.has(id) || poseUses.has(id));
  }, [doc, working, libraryKey, removedKey, poseUses]); // eslint-disable-line react-hooks/exhaustive-deps
  const libLocked = useMemo(() => new Set(libState.locked || []), [libState]);
  // The Library lists this pose's own symbols (and those locked, imported or made here, placed or not); Show all adds the rest.
  const [showAllFor, setShowAllFor] = useState<string | null>(null);
  const showAll = showAllFor === poseItem;
  const notUsed = useMemo(() => {
    const imported = importedOf(doc).symbols, made = new Set(libState.added || []);
    return libItems.filter((id) => !poseUses.has(id) && !libLocked.has(id) && !imported[id] && !made.has(id));
  }, [libItems, poseUses, libLocked, doc, libState]);
  const shownItems = useMemo(() => {
    if (showAll) return libItems;
    const hidden = new Set(notUsed);
    return libItems.filter((id) => !hidden.has(id));
  }, [libItems, notUsed, showAll]);
  // Auto rig: what every symbol of the pose is called, with the character's code.
  const poseNames = useMemo(() => (rigEnding && rigNames ? namesOfPose((item) => working.get(item) ?? doc.symbols.get(item)?.timeline, poseItem, rigNames) : null),
    [rigEnding, rigNames, working, doc, poseItem]);
  const titleOf = (item: string) => { const name = poseNames?.items.get(item); return name ? withEnding(name, rigEnding) : readable(item); };
  const libraryListKey = `${removedKey.length}|${showAll}|${notUsed.length}|${shownItems.join("\n")}|${JSON.stringify(libState)}|${rigEnding}|${poseNames ? JSON.stringify([...poseNames.items]) : ""}`;
  const libraryAddRef = useRef(addSymbolLayer);
  libraryAddRef.current = addSymbolLayer;
  const libraryDrawRef = useRef(drawLibraryPreview);
  libraryDrawRef.current = drawLibraryPreview;
  const libraryDraw = useCallback((item: string, target: HTMLCanvasElement) => libraryDrawRef.current(item, target), []);
  // The Library's preview plays the timelines as they are when it draws.
  const libraryPlayerRef = useRef({ working, levels: stack.map((level) => level.item) });
  libraryPlayerRef.current = { working, levels: stack.map((level) => level.item) };
  const libraryPlayer = useCallback((item: string) => symbolPlayer(renderer, item, {
    levels: libraryPlayerRef.current.levels,
    prepare: () => { renderer.overrides.clear(); for (const [name, timeline] of libraryPlayerRef.current.working) renderer.overrides.set(name, timeline); },
  }), [renderer]);
  const libraryTitle = (rigEnding && poses[0]?.name) || readable(stack[0]?.item || doc.name);
  const libCommit = (map: Map<string, Timeline>) => setHist((h) => commitLinked(h, map));
  /** A library rename (or move into a folder): the items' new names go to the scene too, so colour rules aimed at them keep matching. */
  const renamed = (from: Working, renames: Array<[string, string]>) => {
    const out = renameLibraryItems(doc, from, renames);
    if (out.names.size && onItemsRenamed) {
      const list = [...out.names].map(([fromItem, toItem]) => ({ fromItem, toItem, fromClass: renderer.classOfItem(fromItem), toClass: doc.linkage?.[fromItem] || classOf(toItem) }));
      window.setTimeout(() => onItemsRenamed(list), 0);
    }
    return out;
  };
  /** Items the open pose stands on (the pose and the symbols stepped into): not deleted, renamed or moved while open. */
  const libOpen = () => new Set(stack.map((level) => level.item));
  const libJoin = (folder: string | undefined, leaf: string) => (folder ? `${folder}/${leaf}` : leaf);
  const libGuard = (ids: string[], what: string) => {
    const open = libOpen();
    const blocked = ids.filter((id) => open.has(id));
    const locked = ids.filter((id) => libLocked.has(id));
    if (blocked.length) say(`${readable(leafOf(blocked[0]))} is open (the pose or a symbol you are inside), so it can't be ${what}`);
    else if (locked.length) say(`${readable(leafOf(locked[0]))} is locked: unlock it in the Library menu first`);
    return ids.filter((id) => !open.has(id) && !libLocked.has(id));
  };
  const libActions = {
    add: (item: string) => libraryAddRef.current(item),
    newSymbol: (name?: string) => {
      const made = newLibraryItem(doc, working, name || "Symbol 1");
      libCommit(made.working);
      setElIndex(null); setOthers([]); setLayerIndex(0); setFrame(0);
      setStack((st) => [...st, { item: made.name, m: IDENTITY }]);
      say(`Drawing inside ${readable(leafOf(made.name))} (a new symbol of this character): drag it from the Library onto the pose to use it`);
    },
    edit: (id: string) => {
      if (libLocked.has(id)) { say(`${readable(leafOf(id))} is locked: unlock it in the Library menu to edit it`); return; }
      if (libOpen().has(id)) { const at = stack.findIndex((level) => level.item === id); if (at >= 0) setStack((st) => st.slice(0, at + 1)); return; }
      // Placed in the open level at this frame: step into that one (in place, the rest dimmed), as a double-click on it does.
      const layers = shown?.layers || [];
      for (let li = 0; li < layers.length; li += 1) {
        const key = layerStateAt(layers[li], frame)?.key;
        const el = key?.elements.findIndex((e) => e.k === "instance" && e.item === id) ?? -1;
        if (key && el >= 0) {
          const part = key.elements[el] as Extract<FlaElement, { k: "instance" }>;
          arriving.current = null;
          setStack((st) => [...st, { item: id, m: [...part.m] as Matrix, at: { frame, layer: li, el } }]);
          return;
        }
      }
      setElIndex(null); setOthers([]); setLayerIndex(0); setFrame(0);
      setStack((st) => [...st, { item: id, m: IDENTITY }]);
    },
    rename: (id: string, name: string) => {
      // A part of a pose with a name code: its name goes with the character (Auto rig).
      const spots = poseNames?.places.get(id);
      if (spots) {
        if (spots.length > 1) { say("This symbol is in several places: name each one in Auto rig (right-click the pose)"); return; }
        const wrong = rigName(spots[0].symbol, spots[0].place, name);
        if (wrong) say(wrong);
        return;
      }
      if (name.includes("/")) { say("A name can't have a / in it (that is how folders are written)"); return; }
      if (!libGuard([id], "renamed").length) return;
      libCommit(renamed(working, [[id, libJoin(folderOf(id), name)]]).working);
    },
    duplicate: (ids: string[]) => { const made = duplicateLibraryItems(doc, working, ids); if (made.made.length) libCommit(made.working); },
    remove: (ids: string[]) => {
      const ok = libGuard(ids, "deleted");
      if (!ok.length) return;
      const uses = libraryUses(doc, working, libItems);
      const count = ok.reduce((sum, id) => sum + (uses.get(id) || 0), 0);
      const label = ok.length === 1 ? `“${readable(leafOf(ok[0]))}”` : `${ok.length} items`;
      if (count && !window.confirm(`Delete ${label} from this character's library? ${count === 1 ? "Its instance" : `Their ${count} instances`} in this pose will be removed too.`)) return;
      libCommit(deleteLibraryItems(doc, working, ok));
    },
    lock: (ids: string[], locked: boolean) => libCommit(lockLibraryItems(working, ids, locked)),
    newFolder: (parent: string | undefined, moveIds?: string[]) => {
      const all = libraryFolders(libItems, libState);
      let n = 1;
      while (all.includes(libJoin(parent, `Folder ${n}`))) n += 1;
      const path = libJoin(parent, `Folder ${n}`);
      let map = setLibraryFolders(working, [...(libState.folders || []), path]);
      const moving = moveIds ? libGuard(moveIds, "moved") : [];
      if (moving.length) map = renamed(map, moving.map((id) => [id, libJoin(path, leafOf(id))])).working;
      libCommit(map);
    },
    move: (ids: string[], folder: string | undefined) => {
      const moving = libGuard(ids, "moved").filter((id) => folderOf(id) !== folder);
      if (moving.length) libCommit(renamed(working, moving.map((id) => [id, libJoin(folder, leafOf(id))])).working);
    },
    renameFolder: (path: string, name: string) => {
      if (name.includes("/")) { say("A folder name can't have a / in it"); return; }
      const to = libJoin(folderOf(path), name);
      const inside = libItems.filter((id) => id.startsWith(`${path}/`));
      if (libGuard(inside, "moved").length !== inside.length) return;
      const moved = (f: string) => (f === path ? to : f.startsWith(`${path}/`) ? to + f.slice(path.length) : f);
      let map = setLibraryFolders(working, [...(libState.folders || []).map(moved), ...(libState.folders || []).includes(path) ? [] : [to]]);
      if (inside.length) map = renamed(map, inside.map((id) => [id, moved(id)])).working;
      libCommit(map);
    },
    removeFolder: (path: string) => {
      const parent = folderOf(path);
      const up = (f: string) => (parent ? `${parent}/` : "") + f.slice(path.length + 1);
      const inside = libItems.filter((id) => id.startsWith(`${path}/`));
      if (libGuard(inside, "moved").length !== inside.length) return;
      let map = setLibraryFolders(working, (libState.folders || []).filter((f) => f !== path).map((f) => (f.startsWith(`${path}/`) ? up(f) : f)));
      if (inside.length) map = renamed(map, inside.map((id) => [id, up(id)])).working;
      libCommit(map);
    },
  };
  const libActionsRef = useRef(libActions);
  libActionsRef.current = libActions;
  const libUsesRef = useRef<{ working: Working; uses: Map<string, number> } | null>(null);
  const libWorkingRef = useRef(working);
  libWorkingRef.current = working;
  const libItemsRef = useRef(libItems);
  libItemsRef.current = libItems;
  const shownRef = useRef({ items: shownItems, hidden: notUsed.length });
  shownRef.current = { items: shownItems, hidden: notUsed.length };
  const removedRef = useRef(libraryRemoved);
  removedRef.current = libraryRemoved;
  const libraryModel = useMemo<NativeLibrary>(() => {
    const { items, hidden } = shownRef.current;
    const state = libState;
    const locked = new Set(state.locked || []);
    return {
      kind: "character",
      title: libraryTitle,
      ...(removedKey ? { removed: { count: removedKey.split("\n").length, onPutBack: () => removedRef.current?.onPutBack() } } : {}),
      showAll: { on: showAll, hidden, onChange: (on) => setShowAllFor(on ? poseItem : null) },
      entries: items.map((id) => ({ id, name: poseNames?.items.has(id) ? titleOf(id) : readable(leafOf(id)), folder: folderOf(id), locked: locked.has(id) })).sort((a, b) => a.name.localeCompare(b.name)),
      folders: libraryFolders(items, state),
      usesOf: () => {
        const w = libWorkingRef.current;
        if (libUsesRef.current?.working !== w) libUsesRef.current = { working: w, uses: libraryUses(doc, w, libItemsRef.current) };
        return libUsesRef.current.uses;
      },
      preview: (id, size) => <NativePreview item={id} draw={libraryDraw} size={size} />,
      player: libraryPlayer,
      followsStage: true,
      ...(movementsKey ? { movements: {
        key: movementsKey,
        parts: libWant ? wantKey(libWant.want) : "",
        several: Boolean(libWant && wantCount(libWant.want) > 1),
        find: (show) => {
          const from = swapNow.current;
          let stopped = false;
          if (from) void findArmMovements(from.namesFor, [from.character, ...from.characters.filter((one) => one.id !== from.character.id)], libWant ? [libWant.want] : [{ Left: ARM_ROLES }, { Right: ARM_ROLES }], libWant?.need ?? {}, (list, busy) => {
            movementList.current = list;
            show(list.map((one) => ({ id: one.key, group: wantName(one.want), name: one.label, thumb: one.thumb, player: one.player!, ...(one.characterId === from.character.id ? {} : { owner: { id: one.characterId, name: one.character } }) })), busy);
          }, () => stopped).catch((error: unknown) => { if (!stopped) { show([], false); say(`The movements could not be read: ${error instanceof Error ? error.message : "no connection"}`); } });
          return () => { stopped = true; };
        },
        onUse: (id) => putMovementRef.current(id),
        dragType: "application/x-cb-movement",
      } } : {}),
      dragType: "application/x-cb-native-symbol",
      foldersStartClosed: true,
      newSymbolName: () => { let n = 1; while (doc.symbols.has(`Symbol ${n}`)) n += 1; return `Symbol ${n}`; },
      emptyNote: "This character has no library items.",
      onNewSymbol: (name) => libActionsRef.current.newSymbol(name),
      onEdit: (id) => libActionsRef.current.edit(id),
      onRename: (id, name) => libActionsRef.current.rename(id, name),
      onDuplicate: (ids) => libActionsRef.current.duplicate(ids),
      onDelete: (ids) => libActionsRef.current.remove(ids),
      onLock: (ids, value) => libActionsRef.current.lock(ids, value),
      onNewFolder: (parent, moveIds) => libActionsRef.current.newFolder(parent, moveIds),
      onMoveToFolder: (ids, folder) => libActionsRef.current.move(ids, folder),
      onRenameFolder: (path, name) => libActionsRef.current.renameFolder(path, name),
      onDeleteFolder: (path) => libActionsRef.current.removeFolder(path),
    };
  }, [libraryListKey, libraryTitle, doc, libraryDraw, movementsKey, libWant]); // eslint-disable-line react-hooks/exhaustive-deps
  // In place: the scene's Library panel (⌘L) shows this model.
  useEffect(() => {
    if (!onLibrary) return;
    onLibrary(libraryModel);
  }, [onLibrary, libraryModel]);
  useEffect(() => () => onLibrary?.(null), [onLibrary]);

  // ---- stage
  const layoutKey = `${symbol}`;
  useLayoutEffect(() => {
    // Frame the pose: its first frame's ink, found by drawing it once on a big scratch canvas.
    const SIZE = 1400, S = 0.5;
    const scratch = new OffscreenCanvas(SIZE, SIZE), ctx = scratch.getContext("2d", { willReadFrequently: true })!;
    renderer.overrides.clear();
    ctx.setTransform(S, 0, 0, S, SIZE / 2, SIZE / 2);
    renderer.drawSymbol(ctx, symbol, 0);
    const data = ctx.getImageData(0, 0, SIZE, SIZE).data;
    let x0 = SIZE, y0 = SIZE, x1 = -1, y1 = -1;
    for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) if (data[(y * SIZE + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { setView({ x: -250, y: -450, w: 500, h: 900 }); return; }
    setView({ x: (x0 - SIZE / 2) / S, y: (y0 - SIZE / 2) / S, w: (x1 - x0) / S, h: (y1 - y0) / S });
    // The pose itself opens where the scene is (startFrame); a part stepped into opens on its frame 1.
    setFrame(stack.length === 1 ? startFrame() : 0); setRange([0, 0]); setLayerIndex(0); setElIndex(null); setOthers([]);
    const landed = arriving.current;
    arriving.current = null;
    if (landed) {
      const level = working.get(symbol) ?? doc.symbols.get(symbol)?.timeline;
      const hit = level && pickAt(level, landed.frame, landed.at[0], landed.at[1], 4);
      setFrame(landed.frame);
      // Stepped in, nothing is selected (Illustrator's isolation mode, Animate): the layer of what was double-clicked becomes the current
      // one, so the colour tools never change it unasked.
      if (hit) setLayerIndex(hit.layer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, renderer]);

  // In place the pose is drawn where the character stands on the scene (Animate's Edit in Place), so the scene's canvas, its size and the
  // rest of the scene show around it and the scene's zoom and pan move it. Its placement is measured every frame from the character's box
  // on the scene (three marks at the box's corners: where the box is, how big, turned or flipped) and where the pose sits in that box.
  const placementRef = useRef(placement);
  placementRef.current = placement;
  const placed = Boolean(placement);
  // Rigging mode: the pose stands in the middle of the canvas, as big as fits, upright; its own place on the scene is not touched and is
  // where it is drawn again on leaving. The box its drawing fills at the frame shown (the whole pose's, also inside a part).
  const rigBoxRef = useRef<PartBox | null>(null);
  const poseFrameAt = stack[1]?.at?.frame ?? frame;
  const poseInk = (): PartBox | null => {
    renderer.overrides.clear();
    for (const [name, timeline] of working) renderer.overrides.set(name, timeline);
    const draw = (scratch: OffscreenCanvasRenderingContext2D) => renderer.drawSymbol(scratch as unknown as CanvasRenderingContext2D, poseItem, poseFrameAt);
    const rough = inkBox(draw, { x0: -6000, y0: -6000, x1: 6000, y1: 6000 });
    const ink = rough && (inkBox(draw, { x0: rough.x, y0: rough.y, x1: rough.x + rough.w, y1: rough.y + rough.h }) || rough);
    return ink && { x0: ink.x, y0: ink.y, x1: ink.x + ink.w, y1: ink.y + ink.h };
  };
  const poseInkRef = useRef(poseInk);
  poseInkRef.current = poseInk;
  const riggingRef = useRef(rigging);
  riggingRef.current = rigging;
  useLayoutEffect(() => { rigBoxRef.current = rigging ? poseInkRef.current() : null; }, [rigging]);
  useEffect(() => {
    // Another frame: centred again once it rests there (steady while the playhead is dragged or plays).
    if (!rigging || playing) return;
    const timer = window.setTimeout(() => { rigBoxRef.current = poseInkRef.current() || rigBoxRef.current; }, 150);
    return () => window.clearTimeout(timer);
  }, [rigging, playing, poseFrameAt]);
  useEffect(() => {
    if (!placed) return;
    let raf = 0, lastKey = "", marked: HTMLElement | null = null;
    const marks = [0, 1, 2].map((i) => {
      const mark = document.createElement("i");
      mark.className = "cb-native-place-mark";
      mark.style.cssText = `position:absolute;width:0;height:0;margin:0;padding:0;border:0;pointer-events:none;left:${i === 1 ? "100%" : "0"};top:${i === 2 ? "100%" : "0"}`;
      return mark;
    });
    const measure = () => {
      raf = requestAnimationFrame(measure);
      const place = placementRef.current?.(), el = canvas.current;
      if (!place || !el) return;
      if (marked !== place.box) { marks.forEach((mark) => place.box.appendChild(mark)); marked = place.box; }
      const [a, b, c] = marks.map((mark) => mark.getBoundingClientRect());
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const kx = el.width / r.width, ky = el.height / r.height;
      // The drawing's box (BOX_W x BOX_H pixels, as the scene draws the character) -> this canvas's pixels; then the pose into the box.
      const box: Matrix = [((b.left - a.left) / BOX_W) * kx, ((b.top - a.top) / BOX_W) * ky, ((c.left - a.left) / BOX_H) * kx, ((c.top - a.top) / BOX_H) * ky, (a.left - r.left) * kx, (a.top - r.top) * ky];
      let m = mulM(box, [place.fit.s, 0, 0, place.fit.s, place.fit.tx, place.fit.ty]);
      const page = rigBoxRef.current && place.box.closest(".cb-stage-world")?.getBoundingClientRect();
      if (rigBoxRef.current && page?.width && page.height) {
        const at = centredIn(rigBoxRef.current, { x0: (page.left - r.left) * kx, y0: (page.top - r.top) * ky, x1: (page.right - r.left) * kx, y1: (page.bottom - r.top) * ky });
        m = [at.s, 0, 0, at.s, at.x, at.y];
      }
      const key = m.map((v) => v.toFixed(3)).join(",");
      if (key !== lastKey) { lastKey = key; setPlaceM(m); }
    };
    measure();
    return () => { cancelAnimationFrame(raf); marks.forEach((mark) => mark.remove()); };
  }, [placed]);

  /** The open level -> canvas pixels. In place: the pose's place on the scene, then the parts stepped into (each where it sits in its
   *  parent); elsewhere the level fitted to the stage. `back` is the way back, `s` canvas pixels per unit (for how near is near). */
  type View = { m: Matrix; back: Matrix; s: number };
  const viewOf = useCallback((w: number, h: number): View => {
    let m: Matrix;
    if (placeM) m = stack.slice(1).reduce((outer: Matrix, level) => mulM(outer, level.m), placeM);
    else {
      const s0 = Math.min(w / (view.w * 1.15), h / (view.h * 1.15));
      m = [s0, 0, 0, s0, w / 2 - (view.x + view.w / 2) * s0, h / 2 - (view.y + view.h / 2) * s0];
    }
    return { m, back: invertM(m), s: Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1 };
  }, [placeM, stack, view]);
  /** A canvas point as a point of the open level; a level point on the canvas; a move on the canvas as a move in the level. */
  const toLevel = (v: View, cx: number, cy: number): [number, number] => applyM(v.back, [cx, cy]);
  const onCanvas = (v: View, p: Pt): [number, number] => applyM(v.m, p);
  const levelMove = (v: View, dx: number, dy: number): [number, number] => [v.back[0] * dx + v.back[2] * dy, v.back[1] * dx + v.back[3] * dy];
  shownAreaRef.current = () => {
    if (!placeM) return { c: [view.x + view.w / 2, view.y + view.h / 2], w: view.w, h: view.h };
    const v = viewOf(canvasW, canvasH);
    return { c: toLevel(v, canvasW / 2, canvasH / 2), w: canvasW / v.s, h: canvasH / v.s };
  };

  // The wheel and a trackpad pinch over the stage zoom the scene's canvas about the pointer (and never zoom the page).
  const wheelRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelRef.current = (e) => {
    if (!embedded || !onViewZoom) return;
    e.preventDefault();
    onViewZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY);
  };
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const on = (e: WheelEvent) => wheelRef.current(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);
  const inPlace = Boolean(embedded);
  useEffect(() => {
    if (!inPlace) return;
    const down = (e: KeyboardEvent) => { if (e.code === "Space" && !isTyping(e.target)) setSpaceHeld(true); };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpaceHeld(false); };
    const away = () => setSpaceHeld(false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    window.addEventListener("blur", away);
    return () => { window.removeEventListener("keydown", down, true); window.removeEventListener("keyup", up, true); window.removeEventListener("blur", away); };
  }, [inPlace]);

  // The colour tools' view of what the stage shows (the open level at this frame, with the edits): registered once, reading the latest state.
  const colourState = useRef({ symbol, frame, working, viewOf });
  colourState.current = { symbol, frame, working, viewOf };
  useEffect(() => {
    if (!onColourFrame) return;
    const prepare = () => { const st = colourState.current; renderer.overrides.clear(); for (const [n, t] of st.working) renderer.overrides.set(n, t); return st; };
    onColourFrame({
      getBoundingClientRect: () => canvas.current?.getBoundingClientRect() ?? new DOMRect(),
      contentWindow: {
        cbColorAt: (x, y, scope) => { const el = canvas.current; if (!el) return null; const st = prepare(); return colourAtPoint(renderer, st.symbol, st.frame, st.viewOf(el.width, el.height).m, x * el.width, y * el.height, scope); },
        cbColorPalette: (scope) => paletteOf(renderer, prepare().symbol, scope),
        cbColorRelatives: (hex, scope) => relativesOf(renderer, prepare().symbol, hex, scope),
      },
    });
    return () => onColourFrame(null);
  }, [onColourFrame, renderer]);

  // Onion skin inside the pose (item 27b, Stage C4d-3), as on the scene: the open level's keyframes around the frame, on its unlocked, shown
  // layers ("Selected frames": the selected parts' layers), tinted in the head's colours (or outlined) under the frame. Not while playing.
  // Edit multiple frames inside the pose (Animate): the frames between the ruler's markers (or the frames selected on the pose's timeline,
  // "Selected frames"; or all of them). Their keyframes on the unlocked, shown layers are drawn as they are, at full strength, and a part
  // moved on the stage moves in each of them (spreadMove).
  const [poseFrameSel, setPoseFrameSel] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => {
    const heard = (event: Event) => setPoseFrameSel((event as CustomEvent<{ from: number; to: number } | null>).detail ?? null);
    window.addEventListener("cb-pose-frames", heard);
    return () => window.removeEventListener("cb-pose-frames", heard);
  }, []);
  // The frames between the ruler's markers (components/TimelineHead headSpan): round the frame on screen, as dragged, every frame or the
  // frames selected on the pose's timeline.
  loopRef.current = timelineHead.loop ? loopSpan(timelineHead.poseLoopMarks, poseFrameSel, playLength - 1) : null;
  const poseMultiRange = playing ? null : headSpan(timelineHead, "multi", frame, Infinity, poseFrameSel);
  const poseOnionRange = playing ? null : headSpan(timelineHead, "onion", frame, Infinity, poseFrameSel);
  const poseMultiRangeRef = useRef(poseMultiRange);
  poseMultiRangeRef.current = poseMultiRange;
  const multiFrom = poseMultiRange?.from, multiTo = poseMultiRange?.to;
  const poseMulti = useMemo((): { ghosts: Array<{ frame: number; timeline: Timeline }>; key: string } | null => {
    if (multiFrom == null || multiTo == null || !shown) return null;
    const usable = shown.layers.map((layer) => layer.type !== "folder" && layer.type !== "guide" && layer.type !== "mask" && !layer.locked && !layer.off);
    const nowKey = shown.layers.map((layer) => layerStateAt(layer, frame)?.key.i ?? -1);
    const starts = [...new Set(shown.layers.flatMap((layer, i) => (usable[i] ? layer.frames.map((key) => key.i) : [])))]
      .filter((at) => at !== frame && at >= multiFrom && at <= multiTo)
      .sort((a, b) => Math.abs(a - frame) - Math.abs(b - frame)).slice(0, 24).sort((a, b) => Math.abs(b - frame) - Math.abs(a - frame));
    const ghosts = starts.flatMap((at) => {
      // Only what differs from the frame on screen: a layer still holding the same keyframe there is not drawn twice.
      const own = shown.layers.map((layer, i) => usable[i] && layerStateAt(layer, at) != null && layerStateAt(layer, at)!.key.i !== nowKey[i]);
      if (!own.some(Boolean)) return [];
      return [{ frame: at, timeline: { ...shown, layers: shown.layers.map((layer, i) => (own[i] || layer.type === "folder" || layer.type === "mask" ? layer : { ...layer, off: true })) } }];
    });
    return ghosts.length ? { ghosts, key: `multi|${frame}|${ghosts.map((g) => g.frame).join(",")}` } : null;
  }, [multiFrom, multiTo, shown, frame]);

  const poseOnion = useMemo((): { ghosts: OnionGhost[]; timeline: Timeline; outline: boolean; key: string } | null => {
    // Every unlocked, shown layer (Animate), laid over the frame (paintPose); with Edit multiple frames on too, its keyframes lie under it.
    if (!poseOnionRange || !shown) return null;
    const skinned = shown.layers.map((layer) => layer.type !== "folder" && layer.type !== "guide" && layer.type !== "mask" && !layer.locked && !layer.off);
    if (!skinned.some(Boolean)) return null;
    // Every frame between the markers (Animate), up to where the pose's timeline ends.
    const span = { from: poseOnionRange.from, to: Math.min(poseOnionRange.to, Math.max(0, shown.length - 1)) };
    const ghosts = ghostsBetween(frame, span, { range: timelineHead.onionRange, colors: timelineHead.onionColors, opacity: timelineHead.onionOpacity });
    if (!ghosts.length) return null;
    const timeline: Timeline = { ...shown, layers: shown.layers.map((layer, i) => (skinned[i] || layer.type === "folder" || layer.type === "mask" ? layer : { ...layer, off: true })) };
    return { ghosts, timeline, outline: timelineHead.onionOutline, key: `${ghosts.map((g) => `${g.frame}:${g.color}:${g.alpha}`).join(",")}|${timelineHead.onionOutline}|${skinned.join("")}` };
  }, [timelineHead, poseOnionRange?.from, poseOnionRange?.to, shown, frame]);

  /** Paints the open level as `v` places it on `ctx` (a canvas `cw` × `ch` pixels): the pose with its edits, and inside a part the rest of
   *  the pose dimmed around it. This editor's canvas, or the scene engine's (Stage C4d-3). */
  const paintPose = (ctx: CanvasRenderingContext2D, v: View, cw: number, ch: number) => {
    if (!shown) return;
    renderer.overrides.clear();
    for (const [name, timeline] of working) renderer.overrides.set(name, timeline);
    for (const [name, timeline] of deepPreview) renderer.overrides.set(name, timeline);
    renderer.overrides.set(symbol, shown);
    // Inside a part (Animate's Edit in Place): the rest of the pose stays in view, dimmed, as it stood when the part was stepped into, and the
    // part keeps its place in it: what lies below it is drawn dimmed, then the part in full, then what lies above it dimmed again. Each side is
    // drawn apart first (a mask in it may reset the canvas's alpha), then laid on the stage faded.
    const around = stack.length > 1 && stack.slice(1).every((level) => level.at)
      ? (() => {
        const chain = stack.slice(1).reduce((outer: Matrix, level) => mulM(outer, level.m), IDENTITY as Matrix);
        const root = mulM(v.m, invertM(chain));
        const levels = stack.slice(0, -1).map((level, k) => ({ item: level.item, line: working.get(level.item) ?? doc.symbols.get(level.item)?.timeline, part: stack[k + 1], keep: k < stack.length - 2 }));
        const side = (which: "below" | "above") => {
          for (const level of levels) if (level.line) renderer.overrides.set(level.item, sideOfPart(level.line, level.part.at!.layer, level.part.at!.el, level.part.item, level.keep, which));
          const target = dimCanvases.current[which];
          const canvasNow = target && target.width === cw && target.height === ch ? target : (dimCanvases.current[which] = new OffscreenCanvas(cw, ch));
          const dim = canvasNow.getContext("2d")!;
          dim.setTransform(1, 0, 0, 1, 0, 0);
          dim.globalAlpha = 1;
          dim.clearRect(0, 0, cw, ch);
          dim.setTransform(root[0], root[1], root[2], root[3], root[4], root[5]);
          renderer.drawSymbol(dim, stack[0].item, stack[1].at!.frame);
          for (const level of levels) { const own = working.get(level.item); if (own) renderer.overrides.set(level.item, own); else renderer.overrides.delete(level.item); }
          return canvasNow;
        };
        return { below: side("below"), above: side("above") };
      })()
      : null;
    const fade = (layer: OffscreenCanvas) => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = DIMMED; ctx.drawImage(layer, 0, 0); ctx.restore(); };
    if (around) fade(around.below);
    if (poseMulti) {
      for (const ghost of poseMulti.ghosts) {
        renderer.overrides.set(symbol, ghost.timeline);
        const { canvas: skin, ctx: g } = canvasAt(0, cw, ch);
        g.setTransform(v.m[0], v.m[1], v.m[2], v.m[3], v.m[4], v.m[5]);
        renderer.drawSymbol(g, symbol, ghost.frame);
        laySkin(ctx, skin, g, { frame: ghost.frame, color: "", alpha: 1 }, { outline: false, plain: true }, 1.25 * density);
      }
      renderer.overrides.set(symbol, shown);
    }
    ctx.setTransform(v.m[0], v.m[1], v.m[2], v.m[3], v.m[4], v.m[5]);
    // Past the open timeline's last frame the stage shows nothing of it (Animate): the renderer would loop back to frame 1.
    if (frame < Math.max(1, shown.length)) withMouth(() => renderer.drawSymbol(ctx, symbol, frame));
    // Onion skin over the frame, see-through, so the whole pose takes the tint (Animate; lib/scene/onion laySkinsOver).
    if (poseOnion) {
      renderer.overrides.set(symbol, poseOnion.timeline);
      laySkinsOver(ctx as CanvasRenderingContext2D, poseOnion.ghosts, (g, ghost) => {
        g.setTransform(v.m[0], v.m[1], v.m[2], v.m[3], v.m[4], v.m[5]);
        renderer.drawSymbol(g, symbol, ghost.frame);
      }, { outline: poseOnion.outline }, 1.25 * density);
      renderer.overrides.set(symbol, shown);
    }
    if (around) fade(around.above);
  };
  const paintPoseRef = useRef(paintPose);
  paintPoseRef.current = paintPose;
  /** The open level on the scene engine's canvas: the character's box there -> the pose in the box (its fit) -> the parts stepped into. */
  const stackRef = useRef(stack);
  stackRef.current = stack;
  const engineView = (boxToCanvas: DOMMatrix): View | null => {
    const fit = placementRef.current?.()?.fit;
    if (!fit) return null;
    const root = mulM([boxToCanvas.a, boxToCanvas.b, boxToCanvas.c, boxToCanvas.d, boxToCanvas.e, boxToCanvas.f], [fit.s, 0, 0, fit.s, fit.tx, fit.ty]);
    const m = stackRef.current.slice(1).reduce((outer: Matrix, level) => mulM(outer, level.m), root);
    return { m, back: invertM(m), s: Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1 };
  };
  const engineViewRef = useRef(engineView);
  engineViewRef.current = engineView;
  // The engine paints the pose once it is placed on the scene; until then (and with the engine off) this canvas paints it.
  const enginePaints = Boolean(enginePaint && embedded && placeM);
  const enginePaintRef = useRef(enginePaint);
  enginePaintRef.current = enginePaint;
  // This canvas keeps painting the pose until the engine has painted it once (no blank frame at the hand-over).
  const [engineLive, setEngineLive] = useState(false);
  const engineLiveRef = useRef(false);
  useEffect(() => {
    const engine = enginePaintRef.current;
    if (!enginePaints || !engine) return;
    engine.register((ctx, boxToCanvas) => {
      // In rigging mode it stands in the middle of the canvas, painted here: not in its own place on the scene as well.
      if (riggingRef.current) return;
      const v = engineViewRef.current(boxToCanvas);
      if (!v) return;
      paintPoseRef.current(ctx, v, ctx.canvas.width, ctx.canvas.height);
      if (!engineLiveRef.current) { engineLiveRef.current = true; setEngineLive(true); }
    });
    engine.redraw();
    return () => { engine.register(null); engineLiveRef.current = false; setEngineLive(false); };
  }, [enginePaints]);
  // (In rigging mode it is painted here as well, over the whitened scene.)
  const engineOwns = enginePaints && engineLive && !rigging;

  useEffect(() => {
    const el = canvas.current;
    if (!el || !shown) return;
    const ctx = el.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // In place the scene shows through around the pose; elsewhere a white stage.
    if (embedded) ctx.clearRect(0, 0, el.width, el.height);
    else { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, el.width, el.height); }
    const v = viewOf(el.width, el.height);
    if (engineOwns) enginePaintRef.current?.redraw();
    else { paintPose(ctx, v, el.width, el.height); if (enginePaints) enginePaintRef.current?.redraw(); }
    renderer.overrides.clear();
    for (const [name, timeline] of working) renderer.overrides.set(name, timeline);
    for (const [name, timeline] of deepPreview) renderer.overrides.set(name, timeline);
    renderer.overrides.set(symbol, shown);
    // No per-part registration crosshairs: the single-part transformation point ring (handle-pivot) is the only marker.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Point editing: the main selected part, when it is a drawn shape, shows its anchors (squares) and curve control points (dots).
    let pointsShown = false;
    if (showsPoints && elIndex != null) {
      const shape = shown.layers[layerIndex] && resolveElements(shown.layers[layerIndex], frame)[elIndex];
      if (shape?.k === "shape") {
        const toScreen = (p: Pt): Pt => onCanvas(v, applyM(shape.m, p));
        const { anchors, controls } = shapePoints(shape);
        // As the scene's Direct selection (DirectOverlay, Illustrator): the shape's outline in blue, its curve handles as blue lines with
        // blue dots, its anchors as small squares (white, filled blue when selected); sizes in screen pixels (`density` canvas px each).
        const line = density, grip = 2.5 * density, dot = 2.6 * density;
        ctx.lineWidth = line; ctx.strokeStyle = AI_BLUE;
        ctx.beginPath();
        for (const path of shapeOutlines(shape)) for (const cmd of path) {
          if (cmd[0] === "C") { const [ax, ay] = toScreen([cmd[1], cmd[2]]), [bx, by] = toScreen([cmd[3], cmd[4]]), [x, y] = toScreen([cmd[5], cmd[6]]); ctx.bezierCurveTo(ax, ay, bx, by, x, y); }
          else if (cmd[0] === "Q") { const [qx, qy] = toScreen([cmd[1], cmd[2]]), [x, y] = toScreen([cmd[3], cmd[4]]); ctx.quadraticCurveTo(qx, qy, x, y); }
          else { const [x, y] = toScreen([cmd[1], cmd[2]]); if (cmd[0] === "M") ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        }
        ctx.stroke();
        for (const c of controls) { const [cx, cy] = toScreen(c.at), [ax, ay] = toScreen(c.a), [bx, by] = toScreen(c.b); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(cx, cy); ctx.lineTo(bx, by); ctx.stroke(); }
        ctx.fillStyle = AI_BLUE;
        for (const c of controls) { const [x, y] = toScreen(c.at); ctx.beginPath(); ctx.arc(x, y, dot, 0, Math.PI * 2); ctx.fill(); }
        for (const a of anchors) {
          const [x, y] = toScreen(a);
          if (selPts.some((p) => samePoint(p, a))) { ctx.fillStyle = AI_BLUE; ctx.fillRect(x - grip, y - grip, grip * 2, grip * 2); }
          else { ctx.fillStyle = "#fff"; ctx.fillRect(x - grip, y - grip, grip * 2, grip * 2); ctx.strokeRect(x - grip + line / 2, y - grip + line / 2, grip * 2 - line, grip * 2 - line); }
        }
        // Where the points are on the canvas, for the headless tests.
        el.dataset.points = JSON.stringify([...anchors.slice(0, 60).map((a) => ({ k: "anchor", p: toScreen(a), sel: selPts.some((q) => samePoint(q, a)) })), ...controls.slice(0, 30).map((c) => ({ k: "control", p: toScreen(c.at), a: toScreen(c.a), b: toScreen(c.b) }))]);
        el.dataset.pointCount = String(anchors.length);
        el.dataset.pointSel = String(anchors.filter((a) => selPts.some((p) => samePoint(p, a))).length);
        pointsShown = true;
      }
    }
    if (!pointsShown) { delete el.dataset.points; delete el.dataset.pointCount; delete el.dataset.pointSel; }
    // With the Pencil, Brush, Pen, Circle or Rectangle: the picked drawn shape (the one just drawn) shows its path in blue and its
    // points as solid squares, no box (Illustrator; as on the scene). Direct Selection has its own layer.
    delete el.dataset.traced;
    if (!pointsShown && drawTool && drawTool.mode !== "direct" && elIndex != null) {
      const shape = shown.layers[layerIndex] && resolveElements(shown.layers[layerIndex], frame)[elIndex];
      if (shape?.k === "shape") {
        const toScreen = (p: Pt): Pt => onCanvas(v, applyM(shape.m, p));
        const { anchors } = shapePoints(shape);
        ctx.lineWidth = density; ctx.strokeStyle = AI_BLUE; ctx.fillStyle = AI_BLUE;
        ctx.beginPath();
        for (const path of shapeOutlines(shape)) for (const cmd of path) {
          if (cmd[0] === "C") { const [ax, ay] = toScreen([cmd[1], cmd[2]]), [bx, by] = toScreen([cmd[3], cmd[4]]), [x, y] = toScreen([cmd[5], cmd[6]]); ctx.bezierCurveTo(ax, ay, bx, by, x, y); }
          else if (cmd[0] === "Q") { const [qx, qy] = toScreen([cmd[1], cmd[2]]), [x, y] = toScreen([cmd[3], cmd[4]]); ctx.quadraticCurveTo(qx, qy, x, y); }
          else { const [x, y] = toScreen([cmd[1], cmd[2]]); if (cmd[0] === "M") ctx.moveTo(x, y); else ctx.lineTo(x, y); }
        }
        ctx.stroke();
        for (const a of anchors) { const [x, y] = toScreen(a); ctx.fillRect(x - 2.5 * density, y - 2.5 * density, 5 * density, 5 * density); }
        el.dataset.traced = String(anchors.length);
      }
    }
    // Parts picked on other keyframes: each one's box, where it is (or is being dragged to).
    delete el.dataset.farPicked;
    const picks = farPicked();
    if (picks.length && base) {
      ctx.lineWidth = density; ctx.strokeStyle = AI_BLUE;
      const spots: Pt[] = [];
      for (const f of picks) {
        const layer = shown.layers[f.layer], part = layer?.frames.find((key) => key.i === f.at)?.elements[f.el];
        const box = part && localBoxOf(base.layers[f.layer], f, f.at);
        if (!part || !box) continue;
        const corners = ([[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]] as Pt[]).map((p) => onCanvas(v, applyM(part.m, p)));
        ctx.beginPath();
        corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath(); ctx.stroke();
        spots.push([(corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2]);
      }
      // Where they are on the canvas, for the headless tests.
      el.dataset.farPicked = JSON.stringify(spots);
    }
    if (drag?.kind === "box") {
      // The scene's selection marquee (.cb-selection-marquee).
      ctx.strokeStyle = "#2b9bff"; ctx.fillStyle = "rgba(43,155,255,0.08)"; ctx.lineWidth = density;
      const x = Math.min(drag.from[0], drag.to[0]), y = Math.min(drag.from[1], drag.to[1]), w = Math.abs(drag.to[0] - drag.from[0]), h = Math.abs(drag.to[1] - drag.from[1]);
      ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h);
    }
  }, [renderer, working, shown, symbol, frame, viewOf, stack, layerIndex, elIndex, others, drag, pointMode, selPts, canvasW, canvasH, redrawKey, ui, enginePaints, engineOwns, poseOnion, poseMulti, drawTool?.mode, deepPreview, far, lipKey]);
  // The other frames' picks belong to the frame and markers they were made with.
  useEffect(() => { setFar([]); }, [symbol, frame, multiFrom, multiTo]);
  // The selected points belong to one shape at one frame.
  useEffect(() => { setSelPts([]); }, [symbol, frame, layerIndex, elIndex, pointMode]);
  // After Undo / Redo (or any change to the shape), only the selected points the shape still has stay selected.
  useEffect(() => {
    const ps = pointShape(base);
    if (!ps) return;
    const there = shapePoints(ps.shape).anchors;
    setSelPts((now) => { const kept = now.filter((p) => there.some((a) => samePoint(a, p))); return kept.length === now.length ? now : kept; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working]);

  /**
   * Topmost layer, and part of it, drawn at the point (x, y) of `timeline`'s own space, probed at `scale` pixels per unit.
   * `slop` (pixels) also counts ink that close to the point, as Illustrator's click tolerance: thin lines can be clicked.
   */
  function pickAt(timeline: Timeline, at: number, x: number, y: number, scale: number, slop = 0): { layer: number; el: number } | null {
    renderer.overrides.clear();
    for (const [name, t] of working) renderer.overrides.set(name, t);
    renderer.overrides.set(symbol, timeline);
    const side = Math.max(0, Math.round(slop)) * 2 + 1, centre = (side - 1) / 2;
    const test = (layer: Layer): boolean => {
      const probe = new OffscreenCanvas(side, side), ctx = probe.getContext("2d", { willReadFrequently: true })!;
      ctx.setTransform(scale, 0, 0, scale, -x * scale + centre, -y * scale + centre);
      renderer.drawTimeline(ctx, { name: "", layers: [{ ...layer, parent: null, type: "normal" }], length: timeline.length }, at);
      const data = ctx.getImageData(0, 0, side, side).data;
      for (let k = 3; k < data.length; k += 4) if (data[k] > 8) return true;
      return false;
    };
    for (let i = 0; i < timeline.layers.length; i += 1) {
      const layer = timeline.layers[i];
      if (layer.type === "folder" || layer.type === "guide" || layer.type === "mask" || layer.locked) continue;
      const state = layerStateAt(layer, at);
      if (!state || !test(layer)) continue;
      const parts = resolveElements(layer, at);
      let fallback = -1;
      for (let j = parts.length - 1; j >= 0; j -= 1) {
        // A locked part lets the click through to what is under it.
        if (parts[j].locked || parts[j].off) continue;
        if (fallback < 0) fallback = j;
        const only: Layer = { ...layer, frames: [{ i: state.key.i, d: state.key.d, elements: [parts[j] as FlaElement] }] };
        if (test(only)) return { layer: i, el: j };
      }
      if (!parts.some((part) => part.locked)) return { layer: i, el: fallback < 0 ? Math.max(0, parts.length - 1) : fallback };
    }
    return null;
  }
  /** The part at the pointer on the stage. */
  function pick(cx: number, cy: number): { layer: number; el: number } | null {
    if (!shown || !canvas.current) return null;
    const v = viewOf(canvas.current.width, canvas.current.height), [x, y] = toLevel(v, cx, cy);
    // About 4 screen pixels of tolerance.
    return pickAt(shown, frame, x, y, v.s, 5 * ui);
  }

  /** Double-click: step into the symbol under the pointer (and select what lies under it there); on empty stage, step back out. */
  const onStageDouble = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!shown || !canvas.current || (embedded && (zoomTool || spaceHeld)) || stageTool?.kind === "erase") return;
    // A drawing tool keeps the double-click when it uses it (Pen: finish the path); only Open Select steps into / out of symbols.
    if (drawTool && toolInput.current) { if (toolInput.current.doubleClick(e) || drawTool.mode !== "direct") return; }
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (e.currentTarget.width / rect.width), cy = (e.clientY - rect.top) * (e.currentTarget.height / rect.height);
    // Point editing a shape: a double-click on one of its edges adds an anchor there (the outline keeps its shape).
    const ps = pointShape(base);
    if (ps && pointAt(cx, cy)) return;  // on a point already: nothing to add
    if (ps) {
      const found = edgeAt(ps.shape, ps.local(cx, cy), 7 / ps.scale);
      if (found) {
        const made = addAnchor(ps.shape, found.edge, found.t);
        editShape(ps.layer, ps.el, () => made.shape);
        setSelPts([made.point]);
        setNote("Point added");
        return;
      }
    }
    const hit = pick(cx, cy);
    if (ps && hit && hit.layer === ps.layer && hit.el === ps.el) return;
    if (!hit) {
      if (stack.length > 1) setStack((st) => st.slice(0, -1));
      else if (!rigging) onStepOut?.();
      return;
    }
    const layer = shown.layers[hit.layer];
    const part = resolveElements(layer, frame)[hit.el];
    const inner = part?.k === "instance" ? doc.symbols.get(part.item)?.timeline : undefined;
    if (!part || part.k !== "instance" || !inner) { setNote("Nothing to step into here: this is plain artwork"); return; }
    if (libraryStateOf(working).locked?.includes(part.item)) { setNote(`${readable(part.item.slice(part.item.lastIndexOf("/") + 1))} is locked in the Library: unlock it to edit it`); return; }
    const back = invert(part.m);
    const [x, y] = toLevel(viewOf(canvas.current.width, canvas.current.height), cx, cy);
    arriving.current = { frame: innerFrame(part, layerStateAt(layer, frame)?.offset ?? 0, inner.length), at: [back[0] * x + back[2] * y + back[4], back[1] * x + back[3] * y + back[5]] };
    setStack((st) => [...st, { item: part.item, m: [...part.m] as Matrix, at: { frame, layer: hit.layer, el: hit.el } }]);
  };

  const toCanvas = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [(e.clientX - rect.left) * (e.currentTarget.width / rect.width), (e.clientY - rect.top) * (e.currentTarget.height / rect.height)];
  };
  /** Every part whose artwork touches the box (canvas pixels). */
  function boxPick(x0: number, y0: number, x1: number, y1: number, at = frame): Sel[] {
    if (!shown || !canvas.current) return [];
    const { m: vm } = viewOf(canvas.current.width, canvas.current.height);
    const w = Math.max(1, Math.ceil(x1 - x0)), h = Math.max(1, Math.ceil(y1 - y0));
    const found: Sel[] = [];
    renderer.overrides.clear();
    for (const [name, t] of working) renderer.overrides.set(name, t);
    renderer.overrides.set(symbol, shown);
    shown.layers.forEach((layer, i) => {
      if (layer.type === "folder" || layer.type === "guide" || layer.type === "mask" || layer.locked) return;
      const state = layerStateAt(layer, at);
      // On another frame (Edit multiple frames): only what is not the same keyframe as on screen.
      if (!state || (at !== frame && (layer.off || state.key.i === layerStateAt(layer, frame)?.key.i))) return;
      resolveElements(layer, at).forEach((part, j) => {
        if (part.locked || part.off) return;
        const probe = new OffscreenCanvas(w, h), ctx = probe.getContext("2d", { willReadFrequently: true })!;
        ctx.setTransform(vm[0], vm[1], vm[2], vm[3], vm[4] - x0, vm[5] - y0);
        const only: Layer = { ...layer, parent: null, type: "normal", frames: [{ i: state.key.i, d: state.key.d, elements: [part as FlaElement] }] };
        renderer.drawTimeline(ctx, { name: "", layers: [only], length: shown.length }, at);
        const data = ctx.getImageData(0, 0, w, h).data;
        for (let k = 3; k < data.length; k += 4) if (data[k] > 8) { found.push({ layer: i, el: j }); return; }
      });
    });
    return found;
  }
  const selected = (): Sel[] => [...(elIndex != null ? [{ layer: layerIndex, el: elIndex }] : []), ...others];
  const sameFar = (a: FarSel, b: FarSel) => a.layer === b.layer && a.el === b.el && a.at === b.at;
  /** The picked parts of the other keyframes that are still there, with the markers on. */
  const farPicked = (): FarSel[] => (poseMultiRange && base
    ? far.filter((f) => base.layers[f.layer]?.frames.some((key) => key.i === f.at && key.i >= poseMultiRange.from && key.i <= poseMultiRange.to && Boolean(key.elements[f.el]))) : []);
  /** What a box (canvas pixels) touches on the other keyframes, nearest frame first. */
  const farIn = (x0: number, y0: number, x1: number, y1: number): FarSel[] => {
    const found: FarSel[] = [];
    for (const ghost of [...(poseMulti?.ghosts || [])].reverse()) {
      for (const hit of boxPick(x0, y0, x1, y1, ghost.frame)) {
        const layer = shown!.layers[hit.layer], entry = { ...hit, at: layerStateAt(layer, ghost.frame)!.key.i };
        if (!found.some((f) => sameFar(f, entry))) found.push(entry);
      }
    }
    return found;
  };
  /** The part on another keyframe under the pointer (the top one of the nearest frame). */
  const farAt = (cx: number, cy: number): FarSel | null => {
    const hits = farIn(cx - ui, cy - ui, cx + ui, cy + ui);
    if (!hits.length) return null;
    const first = hits[0], layer = Math.min(...hits.filter((h) => h.at === first.at).map((h) => h.layer));
    return hits.filter((h) => h.at === first.at && h.layer === layer).sort((a, b) => b.el - a.el)[0];
  };
  /** `change` (a matrix applied on the outside) on each part picked on another keyframe, in `preview`. */
  const changeFar = (preview: Map<number, Layer>, list: FarSel[], change: Matrix) => {
    for (const f of list) {
      const layer = preview.get(f.layer) ?? base?.layers[f.layer];
      if (!layer || layer.locked) continue;
      preview.set(f.layer, { ...layer, frames: layer.frames.map((key) => (key.i !== f.at || !key.elements[f.el] ? key
        : { ...key, morph: undefined, elements: key.elements.map((el, i) => (i === f.el ? { ...el, m: mulM(change, el.m) } as FlaElement : el)) })) });
    }
    return preview;
  };
  /** ⌘A with Edit multiple frames: every part on this frame and on the keyframes between the markers. */
  selectAllRef.current = () => {
    if (!poseMultiRangeRef.current || !canvas.current) return false;
    const all = boxPick(0, 0, canvas.current.width, canvas.current.height), others_ = farIn(0, 0, canvas.current.width, canvas.current.height);
    setLayerIndex(all[0]?.layer ?? layerIndex); setElIndex(all[0]?.el ?? null); setOthers(all.slice(1)); setFar(others_);
    setNote(`${all.length + others_.length} parts selected`);
    return true;
  };
  // The colour tools work on the picked parts (as in the old pose view): their scope goes out whenever the selection changes.
  const scopeNow = base && (elIndex != null || others.length) ? renderer.partScope(symbol, base, selected(), frame) : null;
  useEffect(() => { onScope?.(scopeNow); }, [onScope, scopeNow]);
  useEffect(() => () => onScope?.(null), [onScope]);
  // The Library (⌘L) ticks the picked parts' symbols (not while the pose plays: a part may change symbols from frame to frame).
  const pickedNow = embedded && base && !playing
    ? [...new Set(selected().flatMap((o) => { const el = base.layers[o.layer] && resolveElements(base.layers[o.layer], frame)[o.el]; return el?.k === "instance" ? [el.item] : []; }))].join("\n") || (elIndex != null ? "drawing:" : "") : null;
  const pickedItems = (text: string) => (text === "drawing:" ? PLAIN_DRAWING : text ? text.split("\n") : []);
  useEffect(() => { if (pickedNow != null) showPickedSymbols(pickedItems(pickedNow)); }, [pickedNow]); // eslint-disable-line react-hooks/exhaustive-deps
  // A press on the stage shows them again (something else may have been picked in the Library since).
  const pickedRef = useRef(pickedNow);
  pickedRef.current = pickedNow;
  const showPickedAgain = () => window.setTimeout(() => { if (pickedRef.current) showPickedSymbols(pickedItems(pickedRef.current)); }, 0);
  useEffect(() => () => showPickedSymbols([]), []);
  const same = (a: Sel, b: Sel) => a.layer === b.layer && a.el === b.el;

  /** The drawn shape being point-edited (the main selected part, when point editing is on and it is a drawn shape on an unlocked layer), in `timeline`. */
  function pointShape(timeline: Timeline | undefined) {
    if (!showsPoints || elIndex == null || !timeline || !canvas.current || timeline.layers[layerIndex]?.locked) return null;
    const shape = timeline.layers[layerIndex] && resolveElements(timeline.layers[layerIndex], frame)[elIndex];
    if (!shape || shape.k !== "shape") return null;
    const v = viewOf(canvas.current.width, canvas.current.height), s = v.s;
    const m = shape.m, back = invert(m);
    return {
      shape, layer: layerIndex, el: elIndex,
      /** Shape space to canvas pixels, and back. */
      screen: (p: Pt): Pt => onCanvas(v, applyM(m, p)),
      local: (cx: number, cy: number): Pt => applyM(back, toLevel(v, cx, cy)),
      /** A move of (dx, dy) in the level's units, in the shape's own space. */
      delta: (dx: number, dy: number): Pt => [back[0] * dx + back[2] * dy, back[1] * dx + back[3] * dy],
      /** Canvas pixels per shape unit (for how near the pointer must be). */
      scale: s * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || s,
    };
  }
  /** One point edit kept as one undo step. */
  const editShape = (layer: number, el: number, change: (shape: Extract<FlaElement, { k: "shape" }>) => Extract<FlaElement, { k: "shape" }>) => {
    if (!base) return;
    const layers = base.layers.slice();
    layers[layer] = setElement(layers[layer], frame, el, (x) => (x.k === "shape" ? change(x) : x));
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
  };
  deletePointsRef.current = () => {
    const ps = pointShape(base);
    if (!ps || !selPts.length) return false;
    const gone = selPts;
    editShape(ps.layer, ps.el, (shape) => deleteAnchors(shape, gone));
    setSelPts([]);
    setNote(`Deleted ${gone.length} point${gone.length === 1 ? "" : "s"}`);
    return true;
  };

  /** The anchor or control point of the selected drawn shape under the pointer (canvas pixels), when point editing is on. */
  function pointAt(cx: number, cy: number): { ref: PointRef; layer: number; el: number } | null {
    if (!showsPoints || elIndex == null || !shown || !canvas.current || shown.layers[layerIndex]?.locked) return null;
    const shape = shown.layers[layerIndex] && resolveElements(shown.layers[layerIndex], frame)[elIndex];
    if (!shape || shape.k !== "shape") return null;
    const v = viewOf(canvas.current.width, canvas.current.height);
    const screen = (p: Pt): Pt => onCanvas(v, applyM(shape.m, p));
    const { anchors, controls } = shapePoints(shape);
    const R = 9 * ui;
    let best: { ref: PointRef; d: number } | null = null;
    // Anchors win over a control point lying on top of them.
    for (const a of anchors) { const [x, y] = screen(a), d = Math.hypot(x - cx, y - cy); if (d <= R && (!best || d < best.d)) best = { ref: { kind: "anchor", at: a }, d }; }
    if (!best) for (const c of controls) { const [x, y] = screen(c.at), d = Math.hypot(x - cx, y - cy); if (d <= R && (!best || d < best.d)) best = { ref: c, d }; }
    return best ? { ref: best.ref, layer: layerIndex, el: elIndex } : null;
  }

  /** In place, a right-click on the stage: the part under the pointer is picked (unless it is picked already) and its menu opens. */
  const onStageContext = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!embedded) return;
    e.preventDefault();
    if (rigging) return;
    focusRef.current = "stage";
    const rect = e.currentTarget.getBoundingClientRect();
    const hit = pick((e.clientX - rect.left) * (e.currentTarget.width / rect.width), (e.clientY - rect.top) * (e.currentTarget.height / rect.height));
    if (hit && !selected().some((o) => same(o, hit))) { setLayerIndex(hit.layer); setElIndex(hit.el); setOthers([]); }
    setPartMenu({ x: e.clientX, y: e.clientY, hasPart: Boolean(hit) });
  };
  /**
   * Add, Delete or Convert Anchor on the paths Direct Selection picked (at any depth): − takes a point out and the path stays joined,
   * + puts one on a segment, ⇧C turns a point smooth / corner. Outlines sharing that point change with it (an edge two fills share).
   * One undo step (the A tool's own edits: queueEdit). False when the press is on none of the picked paths.
   */
  const anchorOnPicked = (cx: number, cy: number): boolean => {
    if (!canvas.current) return false;
    const v = viewOf(canvas.current.width, canvas.current.height), [lx, ly] = toLevel(v, cx, cy), at = { x: lx, y: ly }, R = (9 * ui) / v.s;
    const picked = nativeDrawings.filter((d) => directIds.includes(d.id));
    let best: { id: string; index: number; t?: number; d: number } | null = null;
    for (const d of picked) {
      const path = d.paths?.[0];
      if (!path) continue;
      if (anchorTool === "add") {
        const hit = hitSegment(path, at, R);
        if (hit && (!best || hit.d < best.d)) best = { id: d.id, index: hit.index, t: hit.t, d: hit.d };
      } else {
        const index = hitAnchor(path, at, R);
        if (index >= 0) { const a = path.anchors[index], dist = Math.hypot(a.x - lx, a.y - ly); if (!best || dist < best.d) best = { id: d.id, index, d: dist }; }
      }
    }
    if (!best) return false;
    const target = picked.find((d) => d.id === best!.id)!, path = target.paths![0];
    if (anchorTool === "add") { queueEdit(target.id, [insertAnchor(path, best.index, best.t ?? 0.5)]); return true; }
    if (anchorTool === "convert") { queueEdit(target.id, [convertDrawAnchor(path, best.index)]); return true; }
    // Delete: the point goes from every outline of that shape that has it (else the shared edge would be cut open there).
    const point = path.anchors[best.index], shape = target.id.split(":").slice(0, target.id.startsWith("nsub:") ? 4 : 3).join(":") + ":";
    for (const d of nativeDrawings) {
      if (!d.id.startsWith(shape)) continue;
      const other = d.paths?.[0];
      const i = other ? other.anchors.findIndex((a) => Math.abs(a.x - point.x) < NEAR_PT * 10 && Math.abs(a.y - point.y) < NEAR_PT * 10) : -1;
      if (!other || i < 0) continue;
      const next = deleteAnchor(other, i);
      queueEdit(d.id, next ? [next] : null);
    }
    return true;
  };
  /** A press with Add, Delete or Convert Anchor: on the picked shape, or at once on another one painted there (Illustrator). */
  const pressAnchorTool = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!base || !canvas.current) return;
    const [cx, cy] = toCanvas(e);
    if (keepsDirect && anchorOnPicked(cx, cy)) return;
    const picked = elIndex != null ? { layer: layerIndex, el: elIndex } : null;
    const other = pick(cx, cy);
    for (const sel of [picked, other]) {
      if (!sel || base.layers[sel.layer]?.locked) continue;
      const shape = base.layers[sel.layer] && resolveElements(base.layers[sel.layer], frame)[sel.el];
      if (!shape || shape.k !== "shape") continue;
      const v = viewOf(canvas.current.width, canvas.current.height), back = invert(shape.m);
      const screen = (p: Pt): Pt => onCanvas(v, applyM(shape.m, p));
      const local: Pt = applyM(back, toLevel(v, cx, cy));
      const scale = v.s * Math.sqrt(Math.abs(shape.m[0] * shape.m[3] - shape.m[1] * shape.m[2])) || v.s;
      const R = 9 * ui, { anchors, controls } = shapePoints(shape);
      const nearest = <T,>(list: T[], at: (item: T) => Pt) => {
        let best: T | null = null, bd = R;
        for (const item of list) { const [x, y] = screen(at(item)), d = Math.hypot(x - cx, y - cy); if (d <= bd) { best = item; bd = d; } }
        return best;
      };
      const anchor = nearest(anchors, (a) => a), edge = edgeAt(shape, local, R / scale);
      // A curve's control dot: shown on the picked shape only.
      const control = anchorTool === "convert" && sel === picked ? nearest(controls, (c) => c.at) : null;
      if (!anchor && !control && !edge) continue;
      if (sel !== picked) { setLayerIndex(sel.layer); setElIndex(sel.el); setOthers([]); }
      const grab = () => e.currentTarget.setPointerCapture(e.pointerId);
      if (anchorTool === "delete") { if (anchor) { editShape(sel.layer, sel.el, (s) => deleteAnchors(s, [anchor])); setSelPts([]); } }
      else if (anchorTool === "add") { if (!anchor && edge) { const made = addAnchor(shape, edge.edge, edge.t); editShape(sel.layer, sel.el, () => made.shape); setSelPts([made.point]); } }
      else if (anchor) { grab(); setSelPts([anchor]); setDrag({ kind: "pull", layer: sel.layer, el: sel.el, shape, at: anchor, start: [cx, cy] }); }
      else if (control) { grab(); setDrag({ kind: "point", layer: sel.layer, el: sel.el, ref: control }); }
      else if (edge) { grab(); setDrag({ kind: "bend", layer: sel.layer, el: sel.el, shape, edge: edge.edge, t: edge.t }); }
      return;
    }
    if (other) { setLayerIndex(other.layer); setElIndex(other.el); setOthers([]); }
  };
  /** Shift-click: the part is picked as well, or let go when it was picked. */
  const pickMore = (hit: Sel) => {
    const now = selected(), next = now.some((o) => same(o, hit)) ? now.filter((o) => !same(o, hit)) : [...now, hit];
    setLayerIndex(next.length ? next[0].layer : hit.layer);
    setElIndex(next.length ? next[0].el : null);
    setOthers(next.slice(1));
  };
  const onStageDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button === 2) return; // the right button opens the part menu (onStageContext)
    // In place: Space-drag or the middle button moves the scene's canvas; the Zoom tool's click zooms it in there (⌥: out).
    if (embedded && (e.button === 1 || (e.button === 0 && spaceHeld))) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      panDrag.current = { x: e.clientX, y: e.clientY };
      setPanning(true);
      return;
    }
    if (embedded && zoomTool && e.button === 0) {
      // As on the scene: a click steps the zoom in (⌥: out) about that spot; a drag draws a box that then fills the window.
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      zoomDrag.current = { x: e.clientX, y: e.clientY, alt: e.altKey, moved: false };
      return;
    }
    focusRef.current = "stage";
    if (rigging) {
      const inner = branchHit(...toCanvas(e));
      if (inner) { setRigPick(inner); return; }
      const found = pick(...toCanvas(e)), tag = found && rigParts.find((part) => part.layer === found.layer && part.el === found.el);
      setRigPick(tag ? tag.place : null);
      if (found && !tag) say("This is a plain drawing: only symbols are named");
      return;
    }
    if (anchorTool) { pressAnchorTool(e); return; }
    if (drawTool && toolInput.current) { toolInput.current.press(e); return; }
    if (stageTool?.kind === "bucket" && e.button === 0 && !rigging) { bucketPress(e.clientX, e.clientY, e.shiftKey); return; }
    if (stageTool?.kind === "cut" && e.button === 0 && !rigging) { cutPress(e.clientX, e.clientY); return; }
    if (stageTool?.kind === "erase" && e.button === 0 && !rigging) { e.preventDefault(); erasePress(e.nativeEvent); return; }
    if (colourPick) { colourPick(e.clientX, e.clientY, { altKey: e.altKey, shiftKey: e.shiftKey }); return; }
    // Rotate / Scale / Reflect with something picked: a click sets the transformation point, a drag turns or scales about it (Illustrator).
    // (Shift held: a drag turns by steps or keeps the shape; only a click then picks another part as well, when it is let go.)
    if (transformTool && e.button === 0 && handleModel && !(e.shiftKey && transformTool === "reflect")) {
      const level = levelPoint(e.clientX, e.clientY);
      if (level) {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag({ kind: "toolPress", tool: transformTool, start: toCanvas(e), level, alt: e.altKey, shift: e.shiftKey });
        return;
      }
    }
    const [cx, cy] = toCanvas(e);
    const point = pointAt(cx, cy);
    if (point && point.ref.kind === "anchor") {
      const a = point.ref.at, has = selPts.some((p) => samePoint(p, a));
      // Option-click: corner <-> curve (Animate's Convert Anchor Point tool).
      if (e.altKey) { editShape(point.layer, point.el, (shape) => convertAnchor(shape, a)); setSelPts([a]); return; }
      // Shift-click adds the anchor to the selected ones, or takes it out.
      if (e.shiftKey) { setSelPts(has ? selPts.filter((p) => !samePoint(p, a)) : [...selPts, a]); return; }
      const from = has ? selPts : [a];
      setSelPts(from);
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: "anchors", layer: point.layer, el: point.el, from, start: [cx, cy] });
      return;
    }
    if (point) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: "point", layer: point.layer, el: point.el, ref: point.ref });
      return;
    }
    // Option-drag on an edge bends it (a straight edge becomes a curve).
    const bending = e.altKey ? pointShape(base) : null;
    const hitEdge = bending && edgeAt(bending.shape, bending.local(cx, cy), 7 / bending.scale);
    if (bending && hitEdge) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: "bend", layer: bending.layer, el: bending.el, shape: bending.shape, edge: hitEdge.edge, t: hitEdge.t });
      return;
    }
    const hit = pick(cx, cy);
    // Point editing a shape: a drag on empty stage or on the shape itself (its edges count, even under another part) draws a box that selects the
    // anchors inside it.
    const editing = pointShape(shown);
    const onEdge = Boolean(editing && edgeAt(editing.shape, editing.local(cx, cy), 7 / editing.scale));
    if (editing && (!hit || onEdge || (hit.layer === layerIndex && hit.el === elIndex))) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: "box", from: [cx, cy], to: [cx, cy], points: { add: e.shiftKey, onShape: Boolean(hit) || onEdge } });
      return;
    }
    // Edit multiple frames: a part of another keyframe is picked and dragged where its ghost shows.
    const other = !hit && shown && poseMultiRangeRef.current ? farAt(cx, cy) : null;
    if (other) {
      const picks = farPicked(), had = picks.some((f) => sameFar(f, other));
      if (e.shiftKey) { setFar(had ? picks.filter((f) => !sameFar(f, other)) : [...picks, other]); return; }
      if (!had) { setElIndex(null); setOthers([]); setFar([other]); }
      const held = !had ? [] : selected().flatMap((o) => { const part = resolveElements(shown!.layers[o.layer], frame)[o.el]; return part ? [{ ...o, m: [...part.m] as Matrix }] : []; });
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: "part", start: [cx, cy], held, far: had ? picks : [other] });
      return;
    }
    if (!hit || !shown) {
      // Empty stage: a drag draws a box (shift keeps what is selected already).
      if (!e.shiftKey) { setElIndex(null); setOthers([]); setFar([]); }
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: "box", from: [cx, cy], to: [cx, cy] });
      return;
    }
    if (e.shiftKey) { pickMore(hit); return; }
    const now = selected(), kept = now.some((o) => same(o, hit)), next: Sel[] = kept ? now : [hit];
    const farHeld = kept ? farPicked() : [];
    if (!kept) setFar([]);
    setLayerIndex(next[0].layer);
    setElIndex(next[0].el);
    setOthers(next.slice(1));
    const held = next.flatMap((o) => { const part = resolveElements(shown.layers[o.layer], frame)[o.el]; return part ? [{ ...o, m: [...part.m] as Matrix }] : []; });
    if (!held.length) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ kind: "part", start: [cx, cy], held, far: farHeld });
  };
  const onStageMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget === canvas.current) lastStageMove.current = { clientX: e.clientX, clientY: e.clientY, altKey: e.altKey };
    const moving = panDrag.current;
    if (moving) {
      onViewPan?.(e.clientX - moving.x, e.clientY - moving.y);
      panDrag.current = { x: e.clientX, y: e.clientY };
      return;
    }
    const zooming = zoomDrag.current;
    if (zooming) {
      if (!zooming.moved && Math.hypot(e.clientX - zooming.x, e.clientY - zooming.y) < 5) return;
      zooming.moved = true;
      setZoomBox({ left: Math.min(zooming.x, e.clientX), top: Math.min(zooming.y, e.clientY), width: Math.abs(e.clientX - zooming.x), height: Math.abs(e.clientY - zooming.y) });
      return;
    }
    if (drawTool && toolInput.current) { toolInput.current.move(e); return; }
    if (!drag || !shown || !canvas.current) return;
    const [cx, cy] = toCanvas(e);
    if (drag.kind === "toolPress") {
      // Reflect has no drag of its own; Rotate and Scale start once the press has moved (a click only sets the point).
      if (drag.tool === "reflect" || !handleModel || Math.hypot(cx - drag.start[0], cy - drag.start[1]) < DRAG_START * density) return;
      setDrag({ kind: "handle", handle: drag.tool === "rotate" ? "rotate" : "scale-tool", frame: handleModel.frame, box: handleModel.box, pivot: handleModel.pivot, start: drag.level,
        held: handleModel.parts.map((p) => ({ layer: p.layer, el: p.el, m: [...p.part.m] as Matrix })) });
      return;
    }
    if (drag.kind === "handle") { moveHandle(e); return; }
    if (drag.kind === "box") { setDrag({ ...drag, to: [cx, cy] }); return; }
    // A press that hardly moves is a click, not a drag (about 4 screen pixels): a part, or picked points, are not nudged by picking
    // them. Once it moves, it moves by the whole way from the press, so nothing jumps.
    const still = (start: [number, number], preview: unknown) => !preview && Math.hypot(cx - start[0], cy - start[1]) < DRAG_START * density;
    // Shift held while moving parts or points keeps the move to a straight line: across, up and down, or 45° (Illustrator, Animate).
    const straight = (dx: number, dy: number): [number, number] => (e.shiftKey ? snapMove45(dx, dy) : [dx, dy]);
    if (drag.kind === "anchors") {
      if (still(drag.start, drag.preview)) return;
      const ps = pointShape(base);
      if (!ps) return;
      const d = ps.delta(...levelMove(viewOf(canvas.current.width, canvas.current.height), ...straight(cx - drag.start[0], cy - drag.start[1])));
      const to = drag.from.map((p): Pt => [p[0] + d[0], p[1] + d[1]]);
      const moved = setElement(base!.layers[drag.layer], frame, drag.el, (el) => (el.k === "shape" ? moveAnchors(el, drag.from, to) : el));
      setDrag({ ...drag, to, preview: new Map([[drag.layer, moved]]) });
      return;
    }
    if (drag.kind === "pull") {
      if (!drag.preview && Math.hypot(cx - drag.start[0], cy - drag.start[1]) < 3 * ui) return;
      const to: Pt = applyM(invert(drag.shape.m), toLevel(viewOf(canvas.current.width, canvas.current.height), cx, cy));
      const pulled = pullAnchor(drag.shape, drag.at, to);
      setDrag({ ...drag, preview: new Map([[drag.layer, setElement(base!.layers[drag.layer], frame, drag.el, (el) => (el.k === "shape" ? pulled : el))]]) });
      return;
    }
    if (drag.kind === "bend") {
      const v = viewOf(canvas.current.width, canvas.current.height);
      const bent = bendEdge(drag.shape, drag.edge, drag.t, applyM(invert(drag.shape.m), toLevel(v, cx, cy)));
      setDrag({ ...drag, preview: new Map([[drag.layer, setElement(base!.layers[drag.layer], frame, drag.el, (el) => (el.k === "shape" ? bent : el))]]) });
      return;
    }
    if (drag.kind === "point") {
      const level = base!.layers[drag.layer] && resolveElements(base!.layers[drag.layer], frame)[drag.el];
      if (!level || level.k !== "shape") return;
      // The pointer, in the level's space and then in the shape's own space.
      const back = invert(level.m), [x, y] = toLevel(viewOf(canvas.current.width, canvas.current.height), cx, cy);
      const to: Pt = [back[0] * x + back[2] * y + back[4], back[1] * x + back[3] * y + back[5]];
      const moved = setElement(base!.layers[drag.layer], frame, drag.el, (el) => (el.k === "shape" ? movePoint(el, drag.ref, to) : el));
      setDrag({ ...drag, preview: new Map([[drag.layer, moved]]) });
      return;
    }
    if (drag.kind !== "part") return;
    if (still(drag.start, drag.preview)) return;
    const [dx, dy] = levelMove(viewOf(canvas.current.width, canvas.current.height), ...straight(cx - drag.start[0], cy - drag.start[1]));
    const preview = new Map<number, Layer>();
    if (e.altKey) {
      // Option/Alt + drag (Animate, Illustrator): the parts stay where they were and a copy of them is dragged, on top of their layer
      // (no instance name of its own, a group of its own); the copies are what is selected after.
      const copies: Sel[] = [], stamp = Date.now().toString(36);
      const byLayer = new Map<number, Array<Sel & { m: Matrix }>>();
      for (const h of drag.held) byLayer.set(h.layer, [...(byLayer.get(h.layer) || []), h]);
      for (const [index, held] of byLayer) {
        const layer = base!.layers[index];
        if (!layer || layer.locked) continue;
        const shownNow = resolveElements(layer, frame);
        preview.set(index, setKeyElements(layer, frame, (els) => {
          const added = held.flatMap((h) => {
            const el = els[h.el] ?? shownNow[h.el];
            if (!el) return [];
            const { name: _name, group, ...rest } = el as FlaElement & { name?: string };
            void _name;
            return [{ ...rest, ...(group ? { group: `${group}-copy-${stamp}` } : {}), m: [h.m[0], h.m[1], h.m[2], h.m[3], h.m[4] + dx, h.m[5] + dy] } as FlaElement];
          });
          added.forEach((_, k) => copies.push({ layer: index, el: els.length + k }));
          return [...els, ...added];
        }));
      }
      setDrag({ ...drag, preview, copies });
      return;
    }
    for (const h of drag.held) preview.set(h.layer, setMatrix(preview.get(h.layer) ?? base!.layers[h.layer], frame, h.el, [h.m[0], h.m[1], h.m[2], h.m[3], h.m[4] + dx, h.m[5] + dy]));
    changeFar(preview, drag.far || [], [1, 0, 0, 1, dx, dy]);
    setDrag({ ...drag, preview, copies: undefined });
  };
  // Pressing or letting go of Shift while parts or points are dragged straightens or frees the move at once (the pointer need not move).
  const lastStageMove = useRef<{ clientX: number; clientY: number; altKey: boolean } | null>(null);
  const onStageMoveRef = useRef(onStageMove);
  onStageMoveRef.current = onStageMove;
  const draggingMove = drag?.kind === "part" || drag?.kind === "anchors";
  useEffect(() => {
    if (!draggingMove) return;
    const key = (event: KeyboardEvent) => {
      const last = lastStageMove.current;
      if ((event.key !== "Shift" && event.key !== "Alt") || !last || !canvas.current) return;
      // Option/Alt the same (Illustrator): pressing it mid-drag leaves the parts where they were and drags a copy, letting go moves them again.
      if (event.key === "Alt") { event.preventDefault(); last.altKey = event.type === "keydown"; }
      const down = event.type === "keydown";
      onStageMoveRef.current({ ...last, shiftKey: event.key === "Shift" ? down : event.shiftKey, altKey: last.altKey, currentTarget: canvas.current } as unknown as React.PointerEvent<HTMLCanvasElement>);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); };
  }, [draggingMove]);
  const onStageUp = (e?: React.PointerEvent<Element>) => {
    if (panDrag.current) { panDrag.current = null; setPanning(false); return; }
    const zooming = zoomDrag.current;
    if (zooming) {
      zoomDrag.current = null;
      setZoomBox(null);
      if (e?.type === "pointercancel") return;
      const out = zooming.alt || Boolean(e?.altKey);
      if (zooming.moved && !out && e) {
        if (onViewZoomRect) onViewZoomRect(zooming.x, zooming.y, e.clientX, e.clientY);
      } else if (onViewZoomStep) onViewZoomStep(out, zooming.x, zooming.y);
      else onViewZoom?.(out ? 1 / 1.25 : 1.25, zooming.x, zooming.y);
      return;
    }
    if (drawTool && toolInput.current && e?.currentTarget === canvas.current) { toolInput.current.release(e); return; }
    const drag = dragNow.current;
    if (drag?.kind === "toolPress") {
      setDrag(null);
      if (e?.type === "pointercancel") return;
      if (drag.shift) {
        const hit = pick(...drag.start);
        if (hit) pickMore(hit);
        return;
      }
      setPivotAt(drag.level);
      // Option+click: the point is set there and the tool's dialog opens about it (once the point is in place).
      if (drag.alt) setDialogAfterPivot((n) => n + 1);
      return;
    }
    if (drag?.kind === "anchors" && drag.to) setSelPts(drag.to);
    if (drag?.kind === "box" && drag.points) {
      const ps = pointShape(shown);
      const big = Math.abs(drag.to[0] - drag.from[0]) > 3 * ui || Math.abs(drag.to[1] - drag.from[1]) > 3 * ui;
      if (ps && big) {
        const [x0, x1] = [Math.min(drag.from[0], drag.to[0]), Math.max(drag.from[0], drag.to[0])], [y0, y1] = [Math.min(drag.from[1], drag.to[1]), Math.max(drag.from[1], drag.to[1])];
        const inside = shapePoints(ps.shape).anchors.filter((a) => { const [x, y] = ps.screen(a); return x >= x0 && x <= x1 && y >= y0 && y <= y1; });
        const next = drag.points.add ? [...selPts, ...inside.filter((a) => !selPts.some((p) => samePoint(p, a)))] : inside;
        setSelPts(next);
        setNote(`${next.length} point${next.length === 1 ? "" : "s"} selected`);
      } else if (!big && !drag.points.add) {
        // A click: drops the selected points; on empty stage with none selected, drops the shape too.
        if (selPts.length || drag.points.onShape) setSelPts([]);
        else { setElIndex(null); setOthers([]); }
      }
      setDrag(null);
      return;
    }
    // Convert Anchor: a click (no drag) on a curve point makes it a corner; on a corner it changes nothing.
    if (drag?.kind === "pull" && !drag.preview && curvedAt(drag.shape, drag.at)) editShape(drag.layer, drag.el, (shape) => convertAnchor(shape, drag.at));
    if ((drag?.kind === "part" || drag?.kind === "point" || drag?.kind === "pull" || drag?.kind === "bend" || drag?.kind === "anchors" || drag?.kind === "handle" || drag?.kind === "pivot") && drag.preview) {
      const preview = drag.preview;
      const layers = base!.layers.map((l, i) => preview.get(i) ?? l);
      const map = new Map(working);
      map.set(symbol, { ...base!, layers, length: lengthOf(layers) });
      setHist((h) => commitLinked(h, map));
      // Several parts' own transformation point goes with them (moved, turned or scaled about it).
      if (groupPivot && (drag.kind === "handle" || drag.kind === "part") && drag.held.length && !(drag.kind === "part" && drag.copies?.length)) {
        const h = drag.held[0], now = preview.get(h.layer), m = now && resolveElements(now, frame)[h.el]?.m;
        if (m) setGroupPivot({ ...groupPivot, at: applyM(mulM(m, invertM(h.m)), groupPivot.at) });
      }
      if (drag.kind === "part" && drag.copies?.length) {
        const copies = drag.copies;
        setLayerIndex(copies[0].layer); setElIndex(copies[0].el); setOthers(copies.slice(1));
        setNote(`${copies.length} ${copies.length === 1 ? "copy" : "copies"} made`);
      }
    } else if (drag?.kind === "box") {
      const big = Math.abs(drag.to[0] - drag.from[0]) > 3 * ui || Math.abs(drag.to[1] - drag.from[1]) > 3 * ui;
      if (big) {
        const inside = boxPick(Math.min(drag.from[0], drag.to[0]), Math.min(drag.from[1], drag.to[1]), Math.max(drag.from[0], drag.to[0]), Math.max(drag.from[1], drag.to[1]));
        const all = [...selected(), ...inside.filter((n) => !selected().some((o) => same(o, n)))];
        const others_ = poseMultiRangeRef.current ? farIn(Math.min(drag.from[0], drag.to[0]), Math.min(drag.from[1], drag.to[1]), Math.max(drag.from[0], drag.to[0]), Math.max(drag.from[1], drag.to[1])) : [];
        const farAll = [...farPicked(), ...others_.filter((n) => !farPicked().some((o) => sameFar(o, n)))];
        setFar(farAll);
        if (all.length) { setLayerIndex(all[0].layer); setElIndex(all[0].el); setOthers(all.slice(1)); }
        setNote(`${all.length + farAll.length} part${all.length + farAll.length === 1 ? "" : "s"} selected`);
      }
    }
    setDrag(null);
  };

  // ---- Free Transform handles (Animate's Q tool) on the selected part, or around several selected parts: scale from the sides and corners,
  // rotate just outside a corner, skew along an edge, drag the transformation point. Each drag is one undo step.
  const boxCache = useRef(new Map<string, Box | null>());
  /** The artwork's box in the part's own space at this frame (drawn alone, found from its pixels; remembered per part and frame). */
  const localBoxOf = (layer: Layer, sel: Sel, at = frame): Box | null => {
    const state = layerStateAt(layer, at);
    const el = state ? resolveElements(layer, at)[sel.el] : undefined;
    if (!state || !el) return null;
    const key = `${symbol}|${sel.layer}|${at - state.key.i}|${JSON.stringify({ ...el, m: 0 })}`;
    if (boxCache.current.has(key)) return boxCache.current.get(key)!;
    renderer.overrides.clear();
    for (const [name, t] of working) renderer.overrides.set(name, t);
    const alone: Layer = { ...layer, parent: null, type: "normal", off: false, frames: [{ i: state.key.i, d: state.key.d, elements: [{ ...el, m: IDENTITY } as FlaElement] }] };
    const ink = inkBox((ctx) => renderer.drawTimeline(ctx, { name: "", layers: [alone], length: Math.max(1, base?.length || 1) }, at), el.k === "shape" ? pointsBounds(el) : null);
    const box = ink ? { x0: ink.x, y0: ink.y, x1: ink.x + Math.max(ink.w, 0.5), y1: ink.y + Math.max(ink.h, 0.5) } : null;
    if (boxCache.current.size > 300) boxCache.current.clear();
    boxCache.current.set(key, box);
    return box;
  };
  /** What the handles hold: one part (its own axes and transformation point) or several (a level-aligned box, turning about its middle). */
  const handleModel = (() => {
    if (!base || !shown || pointMode || drag?.kind === "box" || drag?.kind === "part" || drag?.kind === "point" || drag?.kind === "key") return null;
    const chosen = selected().filter((c) => base.layers[c.layer] && !base.layers[c.layer].locked);
    if (!chosen.length) return null;
    // The base (not a drag preview) so the box stays with the drag's start; the box is drawn through the preview below.
    const parts = chosen.flatMap((c) => { const el = resolveElements(base.layers[c.layer], frame)[c.el]; const box = el && localBoxOf(base.layers[c.layer], c); return el && box ? [{ ...c, part: el, box }] : []; });
    if (!parts.length) return null;
    if (parts.length === 1) {
      const { part: el, box } = parts[0];
      const pv = el.k === "instance" ? el.pivot : pivotOf(el);
      // A drawn shape has no transformation point in the file: one set with Rotate / Scale is kept while it stays picked.
      const ownKey = el.k === "instance" ? null : `${symbol}|${parts[0].layer}:${parts[0].el}`;
      return { frame: el.m, box, pivot: ownKey && groupPivot?.key === ownKey ? groupPivot.at : applyM(el.m, pv), parts, single: el.k === "instance" ? parts[0] : null, groupKey: ownKey };
    }
    const box = boxAround(parts.map((p) => cornersOf(p.part.m, p.box)));
    const groupKey = `${symbol}|${parts.map((p) => `${p.layer}:${p.el}`).sort().join(",")}`;
    const middle: [number, number] = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
    return { frame: IDENTITY as Matrix, box, pivot: groupPivot?.key === groupKey ? groupPivot.at : middle, parts, single: null, groupKey };
  })();
  // The Scale, Rotate and Reflect dialogs: the change is laid over each picked part about the transformation point, as a handle drag does.
  const transformed = (change: NativeChange): Map<number, Layer> | null => {
    if (!base || !handleModel) return null;
    const { frame: own, pivot, parts: held } = handleModel;
    let G: Matrix;
    if (change.kind === "reflect") {
      // The axis is the screen's, whatever turn or flip the character (or the symbols opened on the way) has.
      const v = viewOf(canvas.current?.width || 1, canvas.current?.height || 1).m, seen: Matrix = [v[0], v[1], v[2], v[3], 0, 0];
      const [a, b, c, d] = mulM(invertM(seen), mulM([...reflectMatrix(change.angle), 0, 0], seen));
      G = [a, b, c, d, pivot[0] - (a * pivot[0] + c * pivot[1]), pivot[1] - (b * pivot[0] + d * pivot[1])];
    } else if (change.kind === "rotate") {
      // A flipped character (or part) is seen in a mirror: its own clockwise is the screen's anticlockwise.
      const v = viewOf(canvas.current?.width || 1, canvas.current?.height || 1).m, mirrored = v[0] * v[3] - v[1] * v[2] < 0;
      const turn = ((mirrored ? -change.angle : change.angle) * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
      G = [c, s, -s, c, pivot[0] - (c * pivot[0] - s * pivot[1]), pivot[1] - (s * pivot[0] + c * pivot[1])];
    } else {
      const back = invertM(own), at = applyM(back, pivot);
      G = mulM(mulM(own, [change.fx, 0, 0, change.fy, at[0] * (1 - change.fx), at[1] * (1 - change.fy)]), back);
    }
    const next = new Map<number, Layer>();
    for (const p of held) next.set(p.layer, setMatrix(next.get(p.layer) ?? base.layers[p.layer], frame, p.el, mulM(G, p.part.m)));
    return next;
  };
  /** A solid colour, keeping the see-through of what it replaces. */
  const solidLike = (fill: Fill, hex: string): Fill => ({ t: "solid", color: hex.toLowerCase(), alpha: fill.t === "solid" ? fill.alpha : 1 });
  const paintShape = (shape: ShapeElement, hex: string, which: "fill" | "stroke"): ShapeElement => which === "fill"
    ? { ...shape, fills: shape.fills.map((f) => ({ ...f, style: solidLike(f.style, hex) })), fillStyles: Object.fromEntries(Object.entries(shape.fillStyles).map(([k, f]) => [k, solidLike(f, hex)])) }
    : { ...shape, strokes: shape.strokes.map((st) => ({ ...st, style: { ...st.style, fill: solidLike(st.style.fill, hex) } })), strokeStyles: Object.fromEntries(Object.entries(shape.strokeStyles).map(([k, st]) => [k, { ...st, fill: solidLike(st.fill, hex) }])) };
  const pickedShapes = () => selected().filter((sel) => { const l = base?.layers[sel.layer]; return Boolean(l && !l.locked && resolveElements(l, frame)[sel.el]?.k === "shape"); });
  const colourApi = {
    shapes: () => pickedShapes().length,
    paintShapes: (hex: string, which: "fill" | "stroke") => colourApi.paintShapesLook!(which === "fill" ? hex : null, which === "stroke" ? hex : null),
    paintShapesLook: (fill: string | null, stroke: string | null) => {
      const picks = pickedShapes();
      if (!base || !picks.length || (!fill && !stroke)) return false;
      let layers = base.layers.slice();
      const paint = (el: ShapeElement) => { let out = el; if (fill) out = paintShape(out, fill, "fill"); if (stroke) out = paintShape(out, stroke, "stroke"); return out; };
      for (const p of picks) layers[p.layer] = setElement(layers[p.layer], frame, p.el, (el) => (el.k === "shape" ? paint(el) : el));
      const map = new Map(working);
      map.set(symbol, { ...base, layers, length: lengthOf(layers) });
      setHist((h) => commitLinked(h, map));
      layers = [];
      return true;
    },
  };
  const transformApi: NativeTransform | null = handleModel ? {
    ...colourApi,
    preview: (change) => {
      const preview = change && transformed(change);
      if (!preview) { setDrag(null); return; }
      setDrag({ kind: "handle", handle: "rotate", frame: handleModel.frame, box: handleModel.box, pivot: handleModel.pivot, start: [0, 0], held: handleModel.parts.map((p) => ({ layer: p.layer, el: p.el, m: [...p.part.m] as Matrix })), preview });
    },
    apply: (change) => {
      const next = transformed(change);
      setDrag(null);
      if (!next || !base) return;
      const layers = base.layers.map((l, i) => next.get(i) ?? l);
      const map = new Map(working);
      map.set(symbol, { ...base, layers, length: lengthOf(layers) });
      setHist((h) => commitLinked(h, map));
    },
  } : null;
  useEffect(() => { if (transformRef) transformRef.current = transformApi; });
  useEffect(() => {
    if (!dialogAfterPivot || !stageTool || !("onDialog" in stageTool)) return;
    const open = stageTool.onDialog;
    const timer = window.setTimeout(() => open?.(), 60);
    return () => window.clearTimeout(timer);
  }, [dialogAfterPivot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (transformRef) transformRef.current = null; }, [transformRef]);
  const nudgeRef = useRef<((by: [number, number]) => boolean) | null>(null);
  nudgeRef.current = (by) => {
    const ps = pointShape(base);
    if (ps && selPts.length) {
      const d = ps.delta(by[0], by[1]), from = selPts, to = from.map((p): Pt => [p[0] + d[0], p[1] + d[1]]);
      editShape(ps.layer, ps.el, (shape) => moveAnchors(shape, from, to));
      setSelPts(to);
      return true;
    }
    const picks = farPicked();
    if (!base || (!handleModel && !picks.length)) return false;
    let layers = base.layers.slice();
    for (const p of handleModel?.parts || []) layers[p.layer] = setMatrix(layers[p.layer], frame, p.el, [p.part.m[0], p.part.m[1], p.part.m[2], p.part.m[3], p.part.m[4] + by[0], p.part.m[5] + by[1]]);
    for (const [index, layer] of changeFar(new Map(layers.map((l, i) => [i, l])), picks, [1, 0, 0, 1, by[0], by[1]])) layers[index] = layer;
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    layers = [];
    return true;
  };
  /** A pointer position as a point of the open level (the stage canvas's own pixels, then the fitted view). */
  const levelPoint = (clientX: number, clientY: number): [number, number] | null => {
    const el = canvas.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return toLevel(viewOf(el.width, el.height), (clientX - r.left) * (el.width / r.width), (clientY - r.top) * (el.height / r.height));
  };
  const beginHandle = (handle: Handle) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !handleModel) return;
    e.preventDefault(); e.stopPropagation();
    const start = levelPoint(e.clientX, e.clientY);
    if (!start) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ kind: "handle", handle, frame: handleModel.frame, box: handleModel.box, pivot: handleModel.pivot, start, held: handleModel.parts.map((p) => ({ layer: p.layer, el: p.el, m: [...p.part.m] as Matrix })) });
  };
  const beginPivot = (e: React.PointerEvent<HTMLElement>) => {
    const one = handleModel?.single, groupKey = handleModel?.groupKey;
    if (e.button !== 0 || (!one && !groupKey)) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (one) setDrag({ kind: "pivot", layer: one.layer, el: one.el, m: [...one.part.m] as Matrix });
    else setDrag({ kind: "groupPivot", key: groupKey! });
  };
  const moveHandle = (e: React.PointerEvent<HTMLElement>) => {
    if (!base || (drag?.kind !== "handle" && drag?.kind !== "pivot" && drag?.kind !== "groupPivot")) return;
    const now = levelPoint(e.clientX, e.clientY);
    if (!now) return;
    if (drag.kind === "groupPivot") { setGroupPivot({ key: drag.key, at: now }); return; }
    if (drag.kind === "pivot") {
      const local = applyM(invertM(drag.m), now);
      const moved = setElement(base.layers[drag.layer], frame, drag.el, (el) => (el.k === "instance" ? { ...el, pivot: local } : el));
      setDrag({ ...drag, preview: new Map([[drag.layer, moved]]) });
      return;
    }
    const G = handleTransform(drag.handle, drag.frame, drag.box, drag.start, now, drag.pivot, { shift: e.shiftKey, alt: e.altKey,
      ...(drag.handle === "scale-tool" && canvas.current ? { even: stageTool?.kind === "scale" && stageTool.linked !== false, view: viewOf(canvas.current.width, canvas.current.height).m } : {}) });
    const preview = new Map<number, Layer>();
    for (const h of drag.held) preview.set(h.layer, setMatrix(preview.get(h.layer) ?? base.layers[h.layer], frame, h.el, mulM(G, h.m)));
    changeFar(preview, farPicked(), G);
    setDrag({ ...drag, preview });
  };
  /** Double-click on the transformation point: back to the middle of the part. */
  // ---- Paint Bucket (K) and Scissors (C) inside the pose. The drawn shapes under the click are found top first through the parts
  // (deep.shapes, as Direct Selection reaches them); a shape on the open level, or inside a part ("Fill colour within symbol": that part's own
  // symbol, so every use of it changes, as in Animate), is changed itself; "Fill in current selection" on a part gives the character a colour
  // rule for that use of it instead.
  /** The shape of `entry` changed (on its own symbol's timeline, at the frame shown), one undo step. False when its layer is locked. */
  const editDeepShape = (entry: DeepShape, update: (shape: ShapeElement) => ShapeElement | null): boolean => {
    if (!base) return false;
    const part = entry.ctx >= 0 ? deep.parts[entry.ctx] : null;
    const name = part ? part.item : symbol;
    const timeline = name === symbol ? base : working.get(name) ?? doc.symbols.get(name)?.timeline;
    const layer = timeline?.layers[entry.layer];
    if (!timeline || !layer || layer.locked) return false;
    const when = part ? part.frame : frame;
    const now = resolveElements(layer, when)[entry.el];
    const next = now?.k === "shape" ? update(now) : null;
    if (!next) return false;
    const layers = timeline.layers.slice();
    layers[entry.layer] = setElement(layer, when, entry.el, () => next);
    const map = new Map(working);
    map.set(name, { ...timeline, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    return true;
  };
  /** Screen pixel -> the open level's units (for reach and the bucket's mask). */
  const levelPerPixel = (clientX: number, clientY: number) => {
    const a = levelPoint(clientX, clientY), b = levelPoint(clientX + 1, clientY);
    return a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) || 1 : 1;
  };
  const bucketPress = (clientX: number, clientY: number, shift: boolean) => {
    const tool = stageTool?.kind === "bucket" ? stageTool : null;
    const at = levelPoint(clientX, clientY);
    if (!tool || !at || !base) return;
    // Shift+click: always a line, with the Stroke colour.
    const works = shift ? "stroke" : tool.works || "all";
    const colourFor = (line: boolean) => {
      const hex = line ? tool.stroke : tool.fill;
      if (!hex || hex === "none") { say(line ? "The Stroke is None: choose a Stroke colour first" : "The Fill is None: choose a Fill colour first"); return null; }
      return hex;
    };
    const world = { x: at[0], y: at[1] }, unit = levelPerPixel(clientX, clientY);
    const nested = (entry: DeepShape) => entry.ctx >= 0 && tool.within === "selection" && tool.onRule;
    /** A part's colour clicked with "Fill in current selection": a rule for that colour in that use of the part. */
    const ruleFor = (target: "fill" | "stroke", hex: string) => {
      const el = canvas.current, st = colourState.current;
      if (!el || !st) return false;
      renderer.overrides.clear();
      for (const [n, t] of st.working) renderer.overrides.set(n, t);
      const r = el.getBoundingClientRect();
      const hit = colourAtPoint(renderer, st.symbol, st.frame, st.viewOf(el.width, el.height).m, (clientX - r.left) * (el.width / r.width), (clientY - r.top) * (el.height / r.height), "");
      const original = hit?.original;
      if (!original || !tool.onRule) return false;
      tool.onRule({ from: original, to: hex, target, scope: hit.inPart || hit.path || "*" });
      return true;
    };
    for (const entry of deep.shapes) {
      if (entry.mask || !unmasked(entry, world)) continue;
      const { box } = artOf(entry);
      if (world.x < box[0] || world.x > box[2] || world.y < box[1] || world.y > box[3]) continue;
      const local = applyM(invertM(entry.m), at), spot = { x: local[0], y: local[1] }, grow = Math.sqrt(Math.abs(entry.m[0] * entry.m[3] - entry.m[1] * entry.m[2])) || 1;
      // A line is drawn over the fills of its shape: with All it is looked for first; Fill Only clicks through it.
      if (works !== "fill") {
        const line = lineAt(entry.shape, spot, (4 * unit) / grow);
        if (line) {
          const hex = colourFor(true);
          if (!hex) return;
          if (nested(entry)) { if (!ruleFor("stroke", hex)) say("No colour of the part there"); return; }
          if (!editDeepShape(entry, (shape) => lineColour(shape, line.stroke, line.path, hex))) say("That layer is locked");
          return;
        }
        if (works === "stroke") continue;
      }
      const region = fillAt(entry.shape, spot);
      if (!region) continue;
      const hex = colourFor(false);
      if (!hex) return;
      if (nested(entry)) { if (!ruleFor("fill", hex)) say("No colour of the part there"); return; }
      if (!editDeepShape(entry, (shape) => fillRegion(shape, region.fill, region.paths, hex))) say("That layer is locked");
      return;
    }
    if (works === "stroke") { say(shift ? "Shift+click a line to colour it with the Stroke colour" : "Click a line: the Paint Bucket is set to Stroke Only"); return; }
    const hex = colourFor(false);
    if (!hex) return;
    // No fill there: an empty area the lines close in gets a new fill, in the top shape round it (under its lines).
    let all: [number, number, number, number] | null = null;
    const live = deep.shapes.filter((entry) => !entry.mask);
    for (const entry of live) { const b = artOf(entry).box; if (Number.isFinite(b[0])) all = all ? [Math.min(all[0], b[0]), Math.min(all[1], b[1]), Math.max(all[2], b[2]), Math.max(all[3], b[3])] : [...b]; }
    const outline = all && enclosedRegion((c) => {
      c.lineCap = "round"; c.lineJoin = "round"; c.strokeStyle = "#000"; c.fillStyle = "#000";
      for (const entry of live) {
        c.save();
        c.transform(...entry.m);
        for (const f of entry.shape.fills) if (solidity(f.style) > 0.02) for (const cmds of f.paths) c.fill(new Path2D(cmdsD(cmds)));
        for (const st of entry.shape.strokes) { c.lineWidth = Math.max(st.style.w, 0.3); for (const cmds of st.paths) c.stroke(new Path2D(cmdsD(cmds))); }
        c.restore();
      }
    }, { x0: all[0], y0: all[1], x1: all[2], y1: all[3] }, world, unit);
    if (!outline) { say("Nothing to fill there: click a fill, or an area that lines close in"); return; }
    const holder = live.find((entry) => { const b = artOf(entry).box; return world.x >= b[0] && world.x <= b[2] && world.y >= b[1] && world.y <= b[3]; });
    if (!holder) return;
    const back = invertM(holder.m), local = outline.map((p) => { const q = applyM(back, [p.x, p.y]); return { x: q[0], y: q[1] }; });
    if (!editDeepShape(holder, (shape) => addFill(shape, local, hex))) say("That layer is locked");
    else say("Filled the area the lines close in");
  };
  /**
   * The Scissors (C): the path under the pointer is cut there, nothing need be picked first. The path: the top line or fill edge seen within
   * 6 px; a line and the fill it outlines are one path (lib/native/cutShape), also as two shapes. The part that comes away is a shape of its
   * own just above what stays, and is picked: V, A, the arrows and Delete are then for it alone. One undo step.
   */
  const cutPress = (clientX: number, clientY: number) => {
    const at = levelPoint(clientX, clientY);
    if (!at || !base) return;
    const unit = levelPerPixel(clientX, clientY), reach = 6 * unit, world = { x: at[0], y: at[1] };
    const growOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const pt = (m: Matrix, p: { x: number; y: number }) => { const [x, y] = applyM(m, [p.x, p.y]); return { x, y }; };
    type Found = { entry: DeepShape; ref: PathRef; cmds: ShapeElement["fills"][number]["paths"][number]; d: number };
    let found: Found | null = null, again: Found | null = null;
    /** The path its first cut left picked: near it, the next cut is for it. */
    const begun = cutShows && directIds.length === 1 ? directIds[0] : null;
    for (const entry of deep.shapes) {
      if (entry.mask) continue;
      const { box } = artOf(entry);
      if (!(world.x >= box[0] - reach && world.x <= box[2] + reach && world.y >= box[1] - reach && world.y <= box[3] + reach)) continue;
      const local = pt(invertM(entry.m), world), grow = growOf(entry.m);
      const look = (kind: "f" | "s", style: number, path: number, cmds: Found["cmds"], half: number) => {
        const hit = nearestOnLine(cmds, local), d = hit ? hit.d * grow : Infinity;
        // The top one, unless one further down is clearly nearer.
        const id = `${entry.prefix}${kind}:${style}:${path}`;
        if (!hit || d > Math.max(reach, half) || (id !== begun && found && d > found.d - 1.5 * unit)) return;
        const spot = nearestSpot(cmds, hit);
        if (covered(id, pt(entry.m, spot))) return;
        const one: Found = { entry, ref: { kind, style, path }, cmds, d };
        if (id === begun) again = one;
        if (!found || d <= found.d - 1.5 * unit) found = one;
      };
      entry.shape.strokes.forEach((st, si) => { if (solidity(st.style.fill) > 0.02) st.paths.forEach((cmds, pi) => look("s", si, pi, cmds, (st.style.w / 2) * grow)); });
      entry.shape.fills.forEach((f, si) => { if (solidity(f.style) > 0.02) f.paths.forEach((cmds, pi) => look("f", si, pi, cmds, 0)); });
    }
    const hit = (again ?? found) as Found | null;
    if (!hit) { say("Click on a line or the edge of a shape to cut it there (locked layers are not cut)"); return; }
    // The other half of the same path: the fill a line outlines, or the line along a fill's edge (the nearest one above or below it).
    const from = deep.shapes.indexOf(hit.entry);
    let mate: Found | null = null, mateFar = Infinity;
    deep.shapes.forEach((entry, i) => {
      if (entry.mask || entry.ctx !== hit.entry.ctx || Math.abs(i - from) >= mateFar) return;
      const list = hit.ref.kind === "s" ? entry.shape.fills : entry.shape.strokes, tolerance = 0.25 * growOf(entry.m);
      list.forEach((one, si) => (one.paths as Found["cmds"][]).forEach((cmds, pi) => {
        if (Math.abs(i - from) >= mateFar) return;
        const same = hit.ref.kind === "s" ? sameOutline(hit.cmds, hit.entry.m, cmds, entry.m, tolerance) : sameOutline(cmds, entry.m, hit.cmds, hit.entry.m, tolerance);
        if (same) { mate = { entry, ref: { kind: hit.ref.kind === "s" ? "f" : "s", style: si, path: pi }, cmds, d: 0 }; mateFar = Math.abs(i - from); }
      }));
    });
    const line = hit.ref.kind === "s" ? hit : (mate as Found | null), fill = hit.ref.kind === "f" ? hit : (mate as Found | null);
    /** One path shown picked, its point at the cut filled: a drag with A then takes that end away. */
    const showPath = (one: Found) => {
      const id = `${one.entry.prefix}${one.ref.kind}:${one.ref.style}:${one.ref.path}`;
      pickPointAt(id, world);
      setCutShows(true); setDirectIds([id]);
      setElIndex(null); setOthers([]);
    };
    const made = new Map<DeepShape, CutShape>();
    if (line) {
      const cut = cutStroke(line.entry.shape, line.ref, pt(invertM(line.entry.m), world));
      if (!cut) { showPath(line); say("The line already ends there: click somewhere else along it"); return; }
      made.set(line.entry, cut);
      if (fill && cut.piece) {
        const toFill = mulM(invertM(fill.entry.m), line.entry.m), own = made.get(fill.entry);
        const p = pt(toFill, { x: cut.line[0][1] as number, y: cut.line[0][2] as number }), q = pt(toFill, endOf(cut.line[cut.line.length - 1]));
        const divided = divideFill(own ? own.rest : fill.entry.shape, fill.ref, p, q, spotsAlong(cut.line).map((one) => pt(toFill, one)));
        // In one shape, the line and the fill of the part cut off stay one shape as well.
        if (divided) made.set(fill.entry, own?.piece && divided.piece ? { rest: divided.rest, piece: { ...own.piece, fills: divided.piece.fills, fillStyles: divided.piece.fillStyles } } : divided);
      }
    } else if (fill) {
      const cut = cutFill(fill.entry.shape, fill.ref, pt(invertM(fill.entry.m), world));
      if (!cut) { showPath(fill); say("It is already cut there: click somewhere else on the same edge to cut the part between out"); return; }
      made.set(fill.entry, cut);
    }
    // Written back, each layer's shapes at once: the part cut off goes just above what stays.
    const part = hit.entry.ctx >= 0 ? deep.parts[hit.entry.ctx] : null, name = part ? part.item : symbol, when = part ? part.frame : frame;
    const timeline = name === symbol ? base : working.get(name) ?? doc.symbols.get(name)?.timeline;
    if (!timeline || [...made.keys()].some((entry) => !timeline.layers[entry.layer] || timeline.layers[entry.layer].locked)) { say("That layer is locked"); return; }
    const layers = timeline.layers.slice(), picked: Array<{ layer: number; el: number; piece: ShapeElement }> = [];
    const apart = [...made.values()].some((cut) => cut.piece), stamp = `cut-${Date.now().toString(36)}`;
    for (const index of new Set([...made.keys()].map((entry) => entry.layer))) {
      const here = [...made].filter(([entry]) => entry.layer === index), together = here.filter(([, cut]) => cut.piece).length > 1;
      const pieceOf = (cut: CutShape): FlaElement => ({ ...cut.piece!, ...(together ? { group: stamp } : {}) });
      layers[index] = setKeyElements(layers[index], when, (els) => els.flatMap((el, i) => {
        const cut = here.find(([entry]) => entry.el === i)?.[1];
        if (!cut) return [el];
        const rest = { ...cut.rest, ...(el.group ? { group: el.group } : {}) } as FlaElement;
        return cut.piece ? [rest, pieceOf(cut)] : [rest];
      }));
      for (const [entry, cut] of here) if (cut.piece) picked.push({ layer: index, el: entry.el + 1 + here.filter(([other, c]) => c.piece && other.el < entry.el).length, piece: cut.piece });
    }
    const map = new Map(working);
    map.set(name, { ...timeline, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    const tag = (layer: number, el: number) => (hit.entry.ctx >= 0 ? `nsub:${hit.entry.ctx}:${layer}:${el}` : `nshape:${layer}:${el}`);
    setCutShows(true);
    if (apart) {
      const ids = picked.flatMap(({ layer, el, piece }) => [...piece.fills.flatMap((f, si) => f.paths.map((_, pi) => `${tag(layer, el)}:f:${si}:${pi}`)), ...piece.strokes.flatMap((st, si) => st.paths.map((_, pi) => `${tag(layer, el)}:s:${si}:${pi}`))]);
      pickAllPointsOf(ids);
      setDirectIds(ids);
      if (hit.entry.ctx < 0) { setLayerIndex(picked[0].layer); setElIndex(picked[0].el); setOthers(picked.slice(1).map(({ layer, el }) => ({ layer, el }))); }
      else { setElIndex(null); setOthers([]); }
      say(hit.entry.ctx < 0 ? "Cut out and selected: move it with V or A, or press Delete" : "Cut out and selected: move it with A or the arrow keys, or press Delete");
      return;
    }
    showPath((line || fill)!);
    say(line ? "The line is cut open there: cut it once more to take the part between out" : "Cut there: cut the same edge once more to take the part between out");
  };
  /**
   * The Eraser (E): a drag takes what is under the round pointer off the drawn shapes, through the parts they are in (a part's symbol changes
   * everywhere it is used, Animate). With parts picked, only those. Worked out in screen pixels, so it is the circle seen however the pose is
   * turned or stretched. Shown as it goes, one undo step when let go.
   */
  const erasePress = (press: PointerEvent) => {
    const tool = stageTool?.kind === "erase" ? stageTool : null;
    const o = levelPoint(0, 0), ox = levelPoint(100, 0), oy = levelPoint(0, 100);
    if (!tool || !base || !o || !ox || !oy) return;
    const onScreen = invertM([(ox[0] - o[0]) / 100, (ox[1] - o[1]) / 100, (oy[0] - o[0]) / 100, (oy[1] - o[1]) / 100, o[0], o[1]]);
    const picked = new Set(selected().map((s) => `${s.layer}:${s.el}`));
    const targets = deep.shapes.flatMap((entry) => {
      if (entry.mask) return [];
      const part = entry.ctx >= 0 ? deep.parts[entry.ctx] : null, top = part ? part.top : { layer: entry.layer, el: entry.el };
      if (picked.size && !picked.has(`${top.layer}:${top.el}`)) return [];
      const { box } = artOf(entry), at = ([[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]] as Pt[]).map((p) => applyM(onScreen, p));
      return [{ entry, part, m: mulM(onScreen, entry.m), x0: Math.min(...at.map((p) => p[0])), y0: Math.min(...at.map((p) => p[1])), x1: Math.max(...at.map((p) => p[0])), y1: Math.max(...at.map((p) => p[1])) }];
    });
    const r = tool.size() / 2;
    let trail: EraserTrail | null = null, gone = false;
    const erased = (points: { x: number; y: number }[]) => {
      trail = eraserTrail(points, r, 1, trail);
      const { box } = trail;
      // A shape met more than once (its symbol is used twice) is erased once for each place it is seen in.
      const now = new Map<ShapeElement, { name: string; layer: number; el: number; when: number; next: ShapeElement }>();
      for (const { entry, part, m, ...own } of targets) {
        if (own.x0 > box.x1 || own.x1 < box.x0 || own.y0 > box.y1 || own.y1 < box.y0) continue;
        // What a mask hides there is not erased: some of the circle must be where the shape shows.
        if (entry.clips.length && !trail.points.some((p) => [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [0.7 * r, 0.7 * r], [-0.7 * r, 0.7 * r], [0.7 * r, -0.7 * r], [-0.7 * r, -0.7 * r]].some(([dx, dy]) => { const q = levelPoint(p.x + dx, p.y + dy); return q && unmasked(entry, { x: q[0], y: q[1] }); }))) continue;
        const had = now.get(entry.shape), next = eraseShape(had?.next ?? entry.shape, m, trail, tool.mode);
        if (next) now.set(entry.shape, { name: part ? part.item : symbol, layer: entry.layer, el: entry.el, when: part ? part.frame : frame, next });
      }
      const result = new Map<string, Map<number, Layer>>();
      gone = false;
      const put = (name: string, index: number, change: (layer: Layer) => Layer) => {
        const timeline = name === symbol ? base : working.get(name) ?? doc.symbols.get(name)?.timeline, layers = result.get(name) ?? new Map<number, Layer>(), layer = layers.get(index) ?? timeline?.layers[index];
        if (!layer || layer.locked) return;
        layers.set(index, change(layer));
        result.set(name, layers);
      };
      const empty = (shape: ShapeElement) => shape.fills.every((f) => !f.paths.length) && shape.strokes.every((s) => !s.paths.length);
      for (const one of now.values()) if (!empty(one.next)) put(one.name, one.layer, (layer) => setElement(layer, one.when, one.el, () => one.next));
      // The ones with nothing left go last, the top one first, so the others keep their places.
      for (const one of [...now.values()].filter((item) => empty(item.next)).sort((a, b) => b.el - a.el)) { if (one.name === symbol) gone = true; put(one.name, one.layer, (layer) => setKeyElements(layer, one.when, (els) => els.filter((_, i) => i !== one.el))); }
      return result;
    };
    eraserDrag(press, (x, y) => ({ x, y }), (points) => { const result = erased(points); setEraseLive(result.size ? result : null); }, (points) => {
      const result = points && erased(points);
      setEraseLive(null);
      if (!result?.size) return;
      const map = new Map(working);
      for (const [name, edited] of result) {
        const timeline = name === symbol ? base : working.get(name) ?? doc.symbols.get(name)?.timeline;
        if (!timeline) continue;
        const layers = timeline.layers.map((l, i) => edited.get(i) ?? l);
        map.set(name, { ...timeline, layers, length: lengthOf(layers) });
      }
      setHist((h) => commitLinked(h, map));
      setDirectIds([]);
      if (gone) { setElIndex(null); setOthers([]); }
    });
  };
  /** Rotate / Scale / Reflect click: the transformation point goes to `at` (a symbol keeps it, as dragging the point does). */
  const setPivotAt = (at: Pt) => {
    if (!handleModel || !base) return;
    const one = handleModel.single;
    if (one) {
      const local = applyM(invertM(one.part.m), at);
      edit((l) => setElement(l, frame, one.el, (el) => (el.k === "instance" ? { ...el, pivot: local } : el)), one.layer);
      return;
    }
    if (handleModel.groupKey) setGroupPivot({ key: handleModel.groupKey, at });
  };
  const resetPivot = (e?: React.MouseEvent<HTMLElement>) => {
    if (handleModel?.groupKey) { setGroupPivot(null); return; }
    const one = handleModel?.single;
    if (!one || !base) return;
    const middle: [number, number] = [(one.box.x0 + one.box.x1) / 2, (one.box.y0 + one.box.y1) / 2];
    // Already in the middle: nothing to put back, so the double-click is for what is under the dot (a small symbol has it right
    // where one double-clicks to step inside).
    const pivot = one.part.k === "instance" ? one.part.pivot : null;
    if (e && pivot && Math.hypot(pivot[0] - middle[0], pivot[1] - middle[1]) < 0.5) {
      if (canvas.current) onStageDouble({ clientX: e.clientX, clientY: e.clientY, currentTarget: canvas.current } as unknown as React.MouseEvent<HTMLCanvasElement>);
      return;
    }
    edit((l) => setElement(l, frame, one.el, (el) => (el.k === "instance" ? { ...el, pivot: middle } : el)), one.layer);
  };

  // ---- timeline
  const frameAt = (e: React.PointerEvent<HTMLElement>, left: number) => Math.max(0, Math.floor((e.clientX - left) / CELL));
  const onRowDown = (e: React.PointerEvent<HTMLDivElement>, index: number) => {
    const left = e.currentTarget.getBoundingClientRect().left;
    const f = frameAt(e, left);
    const layer = shown?.layers[index];
    const startKey = layer?.frames.find((k) => k.i === f);
    focusRef.current = "timeline";
    setLayerIndex(index); setElIndex(null);
    if (e.shiftKey) { setRange(([a]) => [Math.min(a, f), Math.max(a, f)]); setFrame(f); return; }
    setFrame(f); setRange([f, f]);
    // Animate: dragging a keyframe moves it; ⌥-drag drops a copy (onto this layer or another one).
    if (startKey && !layer?.locked) {
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ kind: "key", layer: index, from: f, start: f, to: f, copy: e.altKey, toLayer: index, d: startKey.d });
    }
  };
  const onRowMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drag?.kind !== "key") return;
    // The row under the pointer (a copy can go to another layer; a move stays on its own).
    const row = drag.copy ? document.elementsFromPoint(e.clientX, e.clientY).map((el) => (el as HTMLElement).dataset?.layer).find((v) => v != null) : undefined;
    setDrag({ ...drag, to: frameAt(e, e.currentTarget.getBoundingClientRect().left), toLayer: row != null ? Number(row) : drag.toLayer });
  };
  const onRowUp = () => {
    const d = drag;
    setDrag(null);
    if (d?.kind !== "key" || !base) return;
    if (d.copy) {
      if (d.to === d.from && d.toLayer === d.layer) return;
      const target = base.layers[d.toLayer];
      if (!target || target.type === "folder" || target.locked) { setNote("That layer can't take the keyframe (locked or a folder)"); return; }
      const clip = copyFrames(base.layers[d.layer], d.from, d.from + d.d - 1);
      if (holdsSound(target) && clipHasArt(clip)) { setNote(`${SOUND_ONLY}: the keyframe's drawing can't go there`); return; }
      edit((l) => pasteFrames(l, d.to, clip), d.toLayer);
      setLayerIndex(d.toLayer); setFrame(d.to); setRange([d.to, d.to + d.d - 1]);
      setNote(`Copied the keyframe to ${target.name} frame ${d.to + 1}`);
      return;
    }
    if (d.to !== d.from) { edit((l) => moveKeyframe(l, d.from, d.to), d.layer); setFrame(d.to); setRange([d.to, d.to]); }
  };

  // ---- save / open
  const download = () => {
    const edits = editsOf(doc, new Map(working));
    const blob = new Blob([serializeEdits(edits)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `${doc.name}.cb-pose-edits.json`; a.click();
    URL.revokeObjectURL(a.href);
    setNote(`Saved ${Object.keys(edits.symbols).length} edited symbol(s)`);
  };
  const open = async (file: File) => {
    try {
      const edits = parseEdits(await file.text());
      const map = new Map<string, Timeline>();
      const missing = applyEdits(doc, edits, map);
      setHist(history<Working>(map));
      setNote(`Opened ${Object.keys(edits.symbols).length - missing.length} edited symbol(s)${missing.length ? `, ${missing.length} no longer in the document` : ""}`);
    } catch (error) { setNote(error instanceof Error ? error.message : String(error)); }
  };

  const part = shown && elIndex != null && shown.layers[layerIndex] ? resolveElements(shown.layers[layerIndex], frame)[elIndex] : undefined;
  const parts = shown?.layers[layerIndex] ? resolveElements(shown.layers[layerIndex], frame) : [];
  const btn: React.CSSProperties = { padding: "3px 8px", font: "12px system-ui" };
  // ---- Properties: the selected part's place, size, rotation, skew and opacity at this frame. A change on a held span changes that keyframe; on
  // a tween a keyframe is made here first (ops.setElement). Typed numbers are one undo step each; a drag on a number is one undo step in all.
  const scrubbing = useRef(false);
  const previewRef = useRef(valuePreview);
  previewRef.current = valuePreview;
  const commitLayer = useCallback((index: number, next: Layer) => {
    if (!base) return;
    const layers = base.layers.map((l, i) => (i === index ? next : l));
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
  }, [base, working, symbol]);
  useEffect(() => {
    const start = () => { scrubbing.current = true; };
    const end = () => {
      scrubbing.current = false;
      const done = previewRef.current;
      setValuePreview(null);
      // Esc during a drag puts the number back: nothing to keep then.
      if (done && base && JSON.stringify(done.next.frames) !== JSON.stringify(base.layers[done.layer]?.frames)) commitLayer(done.layer, done.next);
    };
    window.addEventListener(SCRUB_START, start);
    window.addEventListener(SCRUB_END, end);
    return () => { window.removeEventListener(SCRUB_START, start); window.removeEventListener(SCRUB_END, end); };
  }, [base, commitLayer]);
  const setPartValue = (change: Partial<PartProps> & { alpha?: number }) => {
    if (!base || elIndex == null || !base.layers[layerIndex]) return;
    if (base.layers[layerIndex].locked) { setNote("This layer is locked: unlock it to change its parts"); return; }
    const now = resolveElements(base.layers[layerIndex], frame)[elIndex];
    if (!now) return;
    const apply = (el: FlaElement): FlaElement => {
      // Opacity is shown in whole %: within that rounding it is the same.
      if (change.alpha != null) return el.k === "instance" && Math.abs(change.alpha - (el.alpha ?? 1)) > 0.005 + 1e-9 ? { ...el, alpha: change.alpha } : el;
      return { ...el, m: withProps(el.m, pivotOf(el), change) } as FlaElement;
    };
    // Back to what it is (Esc during a drag, or the same number typed): nothing to keep, and no keyframe made for it.
    const unchanged = JSON.stringify(apply(now)) === JSON.stringify(now);
    const next = unchanged ? null : setElement(base.layers[layerIndex], frame, elIndex, apply);
    if (scrubbing.current) {
      const preview = next ? { layer: layerIndex, next } : null;
      // Kept at once (not on the next render): the drag's end can come before React draws again.
      previewRef.current = preview;
      setValuePreview(preview);
    } else if (next) commitLayer(layerIndex, next);
  };
  const partProps = part ? propsOf(part.m, pivotOf(part)) : null;
  // The lines of the picked drawn shapes (Animate's stroke: weight, cap, joint), shown and set by the scene's Control bar and Stroke panel.
  const pickedStrokes = (timeline: Timeline | undefined) => {
    const lines: Stroke[] = [];
    if (timeline) for (const pick of selected()) {
      const el = timeline.layers[pick.layer] && resolveElements(timeline.layers[pick.layer], frame)[pick.el];
      if (el?.k === "shape") lines.push(...el.strokes.map((st) => st.style));
    }
    return lines;
  };
  const strokeNow = (() => {
    const lines = embedded ? pickedStrokes(shown) : [];
    if (!lines.length) return null;
    const same = <T,>(values: T[]) => (values.every((v) => v === values[0]) ? values[0] : null);
    return { w: same(lines.map((st) => Math.round(st.w * 100) / 100)), caps: same(lines.map((st) => st.caps)), joints: same(lines.map((st) => st.joints)) };
  })();
  /**
   * The lines picked with Direct Selection (A), at any depth, as the Control bar shows them: weight as seen in the open level (blank when
   * they differ), cap, corner and colour (null when they differ); `paths`: how many paths are picked (fill outlines too).
   */
  const directLook = (() => {
    // As the Stroke panel's changes go (restroke): with Direct Selection in hand.
    if (!embedded || !directIds.length || !base || drawTool?.mode !== "direct") return null;
    const lines: Array<{ w: number; caps: string; joints: string; colour: string | null }> = [];
    let paths = 0, locked = false;
    for (const id of directIds) {
      const ref = shapeRefOf(id);
      if (!ref) continue;
      paths += 1;
      if (ref.kind !== "s") continue;
      const part = ref.ctx >= 0 ? deep.parts[ref.ctx] : null;
      if (ref.ctx >= 0 && !part) continue;
      const timeline = part ? working.get(part.item) ?? doc.symbols.get(part.item)?.timeline : base;
      const layer = timeline?.layers[ref.layer], element = layer && resolveElements(layer, part ? part.frame : frame)[ref.el];
      if (!layer || !element || element.k !== "shape") continue;
      if (layer.locked) locked = true;
      const st = element.strokes[ref.style]?.style;
      if (!st) continue;
      const placed = deep.shapes.find((entry) => entry.ctx === ref.ctx && entry.layer === ref.layer && entry.el === ref.el)?.m;
      const k = placed ? Math.sqrt(Math.abs(placed[0] * placed[3] - placed[1] * placed[2])) || 1 : 1;
      const raw = styleColour(st.fill);
      lines.push({ w: Math.round(st.w * k * 100) / 100, caps: st.caps, joints: st.joints, colour: raw ? hexOf(parseColour(raw) ?? { r: 0, g: 0, b: 0, a: 1 }) : null });
    }
    if (!paths) return null;
    const same = <T,>(values: T[]) => (values.length && values.every((v) => v === values[0]) ? values[0] : null);
    return { paths, locked, stroke: lines.length ? { w: same(lines.map((l) => l.w)), caps: same(lines.map((l) => l.caps)), joints: same(lines.map((l) => l.joints)) } : { w: null, caps: null, joints: null },
      colour: same(lines.map((l) => l.colour)) };
  })();
  /** A stroke style as the Stroke panel changes it: weight, cap, corner and the extras (Stroke.line). */
  /**
   * A stroke style as the Stroke panel changes it: weight, cap, corner and the extras (Stroke.line). `k`: how much the shape is scaled
   * into the open level; the panel's weight and dash lengths are what is seen there, so they are divided by it (the shape's own units).
   */
  const restyleStroke = (st: Stroke, change: PoseStrokeChange, k = 1): Stroke => {
    const own = (v: number) => v / (k || 1);
    const out: Stroke = { ...st, ...(change.w != null ? { w: Math.max(0, own(change.w)) } : {}), ...(change.caps ? { caps: change.caps } : {}),
      ...(change.joints ? { joints: change.joints, miter: change.joints === "miter" ? Math.max(st.miter || 0, 3) : st.miter } : {}) };
    const want = change.line;
    if (!want) return out;
    const next: NonNullable<Stroke["line"]> = { ...(st.line || {}) };
    if ("dash" in want) {
      delete next.dash; delete next.gap; delete next.dash2; delete next.gap2;
      if (want.dash != null) Object.assign(next, { dash: own(want.dash), ...(want.gap ? { gap: own(want.gap) } : {}), ...(want.dash2 ? { dash2: own(want.dash2) } : {}), ...(want.gap2 ? { gap2: own(want.gap2) } : {}) });
    }
    if (want.profile) delete next.widths; // a shape chosen here takes the place of the file's own
    if (want.profile) { if (want.profile === "uniform") delete next.profile; else next.profile = want.profile; }
    if (want.arrowStart) { if (want.arrowStart === "none") delete next.arrowStart; else next.arrowStart = want.arrowStart; }
    if (want.arrowEnd) { if (want.arrowEnd === "none") delete next.arrowEnd; else next.arrowEnd = want.arrowEnd; }
    if (Object.keys(next).length) out.line = next; else delete out.line;
    return out;
  };
  /**
   * Edit multiple frames: the same drawn shape (element `el`) in each other keyframe of `layer` between the markers gets `update` too,
   * so a Stroke panel change reaches every frame being edited in one go (one undo step with the frame on screen).
   */
  const acrossKeys = (layer: Layer, el: number, update: (shape: ShapeElement) => ShapeElement): Layer => {
    const range = poseMultiRangeRef.current;
    if (!range || layer.locked) return layer;
    const edited = layerStateAt(layer, frame)?.key.i;
    let out = layer;
    for (const key of layer.frames) {
      if (key.i === edited || key.i < range.from || key.i > range.to || key.elements[el]?.k !== "shape") continue;
      out = setElement(out, key.i, el, (x) => (x.k === "shape" ? update(x) : x));
    }
    return out;
  };
  /**
   * Stroke panel with Direct Selection (A): just the picked paths, at any depth (inside parts too, as the A tool's own edits are).
   * A picked line takes the change alone (split from the lines sharing its style); a picked fill outline with no line gets one along it,
   * in the colour of its fill and the panel's setting (Illustrator: giving a path a stroke). One undo step.
   */
  const restrokePaths = (change: PoseStrokeChange): string | null => {
    if (!base) return "Open a pose first.";
    const byElement = new Map<string, ShapeRef[]>();
    const ownerOf = new Map<string, number>();
    for (const id of directIds) {
      const ref = shapeRefOf(id);
      if (!ref) continue;
      const part = ref.ctx >= 0 ? deep.parts[ref.ctx] : null;
      if (ref.ctx >= 0 && !part) continue;
      // A symbol used twice is changed through its first place only (its other places are the same symbol).
      const name = part ? part.item : symbol;
      if (!ownerOf.has(name)) ownerOf.set(name, ref.ctx);
      if (ownerOf.get(name) !== ref.ctx) continue;
      const key = `${ref.ctx}:${ref.layer}:${ref.el}`;
      byElement.set(key, [...(byElement.get(key) || []), ref]);
    }
    const result = new Map<string, Map<number, Layer>>();
    let changed = 0;
    /** What stays picked: the same paths in their new places (a fill outline given a line: the new line). */
    const pickedNow: string[] = [];
    for (const refs of byElement.values()) {
      const { ctx, layer, el } = refs[0];
      const part = ctx >= 0 ? deep.parts[ctx] : null;
      const name = part ? part.item : symbol;
      const timeline = part ? working.get(part.item) ?? doc.symbols.get(part.item)?.timeline : base;
      if (!timeline) continue;
      const at = part ? part.frame : frame;
      if (!result.has(name)) result.set(name, new Map());
      const out = result.get(name)!;
      const now = out.get(layer) ?? timeline.layers[layer];
      const element = now && resolveElements(now, at)[el];
      if (!now || now.locked || !element || element.k !== "shape") continue;
      const prefix = ctx >= 0 ? `nsub:${ctx}:${layer}:${el}` : `nshape:${layer}:${el}`;
      // How much this shape is scaled into the open level: what the panel sets is what is seen there.
      const placed = deep.shapes.find((entry) => entry.ctx === ctx && entry.layer === layer && entry.el === el)?.m;
      const k = placed ? Math.sqrt(Math.abs(placed[0] * placed[3] - placed[1] * placed[2])) || 1 : 1;
      // Each stroke entry as it will be, with the picked lines in it (their path indexes there).
      const entries: Array<{ style: Stroke; paths: Path[]; picked: number[] }> = [];
      const pickedLines = new Map<number, Set<number>>();
      for (const ref of refs) if (ref.kind === "s") pickedLines.set(ref.style, (pickedLines.get(ref.style) || new Set()).add(ref.path));
      const split: typeof entries = [];
      element.strokes.forEach((entry, si) => {
        const paths = pickedLines.get(si);
        if (!paths) { entries.push({ style: entry.style, paths: entry.paths, picked: [] }); return; }
        // The whole entry picked: it changes in place; else the picked lines leave it for an entry of their own.
        if (paths.size >= entry.paths.length) { entries.push({ style: restyleStroke(entry.style, change, k), paths: entry.paths, picked: entry.paths.map((_, pi) => pi) }); return; }
        entries.push({ style: entry.style, paths: entry.paths.filter((_, pi) => !paths.has(pi)), picked: [] });
        const mine = entry.paths.filter((_, pi) => paths.has(pi));
        split.push({ style: restyleStroke(entry.style, change, k), paths: mine, picked: mine.map((_, j) => j) });
      });
      entries.push(...split);
      // Fill outlines with no line of their own: a new line along each, in the panel's setting and in the colour of the fill it
      // goes round (so the shape keeps its look: a brush shape stays one colour); a fill that is not one colour takes the panel's.
      const fillRefs = refs.filter((ref) => ref.kind === "f");
      const outlines = fillRefs.map((ref) => element.fills[ref.style]?.paths[ref.path]).filter((c): c is Path => Boolean(c));
      if (outlines.length && change.base) {
        const b = change.base;
        const lengths = new Set(["dash", "gap", "dash2", "gap2"]);
        const extras = Object.fromEntries(Object.entries(b.line).filter(([, v]) => v != null).map(([key, v]) => [key, lengths.has(key) ? (v as number) / k : v]));
        const byColour = new Map<string, { fill: Fill; paths: Path[] }>();
        for (const ref of fillRefs) {
          const own = element.fills[ref.style], path = own?.paths[ref.path];
          if (!path) continue;
          const fill: Fill = own.style.t === "solid" ? { t: "solid", color: own.style.color, alpha: own.style.alpha } : { t: "solid", color: b.colour, alpha: 1 };
          const key = fill.t === "solid" ? `${fill.color}|${fill.alpha}` : "";
          byColour.set(key, { fill, paths: [...(byColour.get(key)?.paths || []), path] });
        }
        for (const { fill, paths } of byColour.values()) {
          const style: Stroke = { w: b.w / k, caps: b.caps, joints: b.joints, miter: 3, scale: "normal", fill, ...(Object.keys(extras).length ? { line: extras } : {}) };
          entries.push({ style: restyleStroke(style, change, k), paths, picked: paths.map((_, j) => j) });
        }
      } else fillRefs.forEach((ref) => pickedNow.push(`${prefix}:f:${ref.style}:${ref.path}`));
      if (!pickedLines.size && !(outlines.length && change.base)) continue;
      const kept = entries.filter((entry) => entry.paths.length);
      kept.forEach((entry, si) => entry.picked.forEach((pi) => pickedNow.push(`${prefix}:s:${si}:${pi}`)));
      const strokes = kept.map(({ style, paths }) => ({ style, paths }));
      const strokeStyles: Record<number, Stroke> = {};
      strokes.forEach((entry, i) => { strokeStyles[i + 1] = entry.style; });
      const restyled = setElement(now, at, el, () => ({ ...element, strokes, strokeStyles }));
      // Edit multiple frames (the open level only: inside a part the markers are not its frames): the picked lines' styles change in the
      // other keyframes too, wherever the same line style is used in that shape.
      const oldStyles = new Map([...pickedLines.keys()].map((si) => [JSON.stringify(element.strokes[si]?.style), element.strokes[si]?.style] as const));
      out.set(layer, ctx < 0 && oldStyles.size ? acrossKeys(restyled, el, (shape) => {
        const swap = (st: Stroke) => (oldStyles.has(JSON.stringify(st)) ? restyleStroke(st, change, k) : st);
        return { ...shape, strokes: shape.strokes.map((entry) => ({ ...entry, style: swap(entry.style) })), strokeStyles: Object.fromEntries(Object.entries(shape.strokeStyles).map(([n, st]) => [n, swap(st)])) };
      }) : restyled);
      changed += 1;
    }
    if (!changed) return "The picked paths can't take a line here (a locked layer, or nothing picked).";
    const map = new Map(working);
    for (const [name, edited] of result) {
      const timeline = name === symbol ? base : working.get(name) ?? doc.symbols.get(name)?.timeline;
      if (!timeline || !edited.size) continue;
      const layers = timeline.layers.map((l, i) => edited.get(i) ?? l);
      map.set(name, { ...timeline, layers, length: lengthOf(layers) });
    }
    setHist((h) => commitLinked(h, map));
    setDirectIds(pickedNow);
    return null;
  };
  /** Stroke panel / Control bar in a pose: the lines of the picked drawn shapes get the weight, cap or corner (one undo step). */
  const restroke = (change: PoseStrokeChange): string | null => {
    if (!base) return "Open a pose first.";
    if (drawTool?.mode === "direct" && directIds.length) return restrokePaths(change);
    const picks = selected();
    if (!picks.length) return "Pick a drawn shape in the pose to change its lines.";
    // Dashes, width shape and arrowheads (Stroke.line), drawn as the scene's lines are.
    const lineOf = (st: Stroke): Stroke["line"] => {
      const want = change.line;
      if (!want) return st.line;
      const next: NonNullable<Stroke["line"]> = { ...(st.line || {}) };
      if ("dash" in want) {
        delete next.dash; delete next.gap; delete next.dash2; delete next.gap2;
        if (want.dash != null) Object.assign(next, { dash: want.dash, ...(want.gap ? { gap: want.gap } : {}), ...(want.dash2 ? { dash2: want.dash2 } : {}), ...(want.gap2 ? { gap2: want.gap2 } : {}) });
      }
      if (want.profile) delete next.widths; // a shape chosen here takes the place of the file's own
      if (want.profile) { if (want.profile === "uniform") delete next.profile; else next.profile = want.profile; }
      if (want.arrowStart) { if (want.arrowStart === "none") delete next.arrowStart; else next.arrowStart = want.arrowStart; }
      if (want.arrowEnd) { if (want.arrowEnd === "none") delete next.arrowEnd; else next.arrowEnd = want.arrowEnd; }
      return Object.keys(next).length ? next : undefined;
    };
    const restyle = (st: Stroke): Stroke => {
      const out: Stroke = { ...st, ...(change.w != null ? { w: Math.max(0, change.w) } : {}), ...(change.caps ? { caps: change.caps } : {}),
        ...(change.joints ? { joints: change.joints, miter: change.joints === "miter" ? Math.max(st.miter || 0, 3) : st.miter } : {}) };
      const line = lineOf(st);
      if (line) out.line = line; else delete out.line;
      return out;
    };
    const layers = base.layers.slice();
    let changed = 0, parts = 0, locked = 0;
    for (const pick of picks) {
      const layer = layers[pick.layer];
      const el = layer && resolveElements(layer, frame)[pick.el];
      if (!el) continue;
      if (layer.locked) { locked += 1; continue; }
      if (el.k !== "shape") { parts += 1; continue; }
      if (!el.strokes.length) continue;
      const restyleShape = (x: ShapeElement): ShapeElement => ({ ...x, strokes: x.strokes.map((st) => ({ ...st, style: restyle(st.style) })), strokeStyles: Object.fromEntries(Object.entries(x.strokeStyles).map(([k, st]) => [k, restyle(st)])) });
      // Edit multiple frames: the same shape in the other keyframes between the markers takes the change too.
      layers[pick.layer] = acrossKeys(setElement(layer, frame, pick.el, (x) => (x.k === "shape" ? restyleShape(x) : x)), pick.el, restyleShape);
      changed += 1;
    }
    if (!changed) return locked ? "This layer is locked: unlock it to change its lines." : parts ? "A part is picked: step into it (double-click) to change its lines, as in Animate." : "The picked shapes have no lines (strokes).";
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
    return null;
  };
  // In place: the scene's Control bar shows and sets them (lib/poseNumbers).
  const numbersNow = embedded && (elIndex != null || others.length) && part && partProps
    ? JSON.stringify({ label: shown?.layers[layerIndex]?.name || "Part", count: 1 + others.length, locked: Boolean(shown?.layers[layerIndex]?.locked),
      numbers: { x: partProps.x, y: partProps.y, w: partProps.w, h: partProps.h, rotation: partProps.rotation }, alpha: part.k === "instance" ? part.alpha ?? 1 : null, stroke: strokeNow })
    // Paths picked with Direct Selection: their lines' weight and colour (the Stroke panel and the weight box change just those paths).
    : directLook ? JSON.stringify({ label: `${directLook.paths} path${directLook.paths === 1 ? "" : "s"} picked`, count: 1, locked: directLook.locked, numbers: null, alpha: null,
      stroke: directLook.stroke, paths: directLook.paths, strokeColour: directLook.colour }) : "";
  useEffect(() => { showPoseNumbers(numbersNow ? JSON.parse(numbersNow) as PoseNumbers : null); }, [numbersNow]);
  useEffect(() => { onPoseChange(setPartValue); onPoseStroke(restroke); });
  useEffect(() => () => { showPoseNumbers(null); onPoseChange(null); onPoseStroke(null); }, []);
  // The tween at the playhead on the picked layer: its ease can be changed (classic and shape tweens, as in Animate's Properties panel).
  const tween = base ? tweenAt(base.layers[layerIndex], frame) : null;
  // The same tween as the Animate file has it (same layer name, same start): what Reset goes back to.
  const fileLayer = base && doc.symbols.get(symbol)?.timeline.layers.find((l) => l.name === base.layers[layerIndex]?.name);
  const fileTween = tween && fileLayer ? fileLayer.frames.find((k) => k.i === tween.i && k.d === tween.d && k.tween === tween.tween) : undefined;
  const setTweenEase = (ease: Ease | undefined) => {
    if (!tween) return;
    const at = tween.i;
    setEasePreview(null);
    edit((l) => (ease ? setEase(l, at, ease) : { ...l, frames: l.frames.map((k) => (k.i === at ? { ...k, ease: undefined } : k)) }), layerIndex);
    setNote(`Ease on ${base?.layers[layerIndex]?.name} ${at + 1}–${at + tween.d}: ${easeWords(ease)}`);
  };

  // The standalone editor's toolbar, side panel, library menu and timeline: built only when shown (never in place,
  // where the scene's panels stand in for them; building them on every pan or zoom cost the most of each redraw).
  const toolbarEl = () => (
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        {!embedded && <select value={stack[0].item} onChange={(e) => setStack([{ item: e.target.value, m: IDENTITY }])}>{poses.map((p) => <option key={p.item} value={p.item}>{p.name}</option>)}</select>}
        {stack.length > 1 && <button style={btn} onClick={() => setStack((s) => s.slice(0, -1))}>Up</button>}
        {!embedded && <span style={{ font: "12px system-ui" }}>{stack.map((l) => short(l.item)).join(" › ")}</span>}
        <button data-testid="insert-frame" style={btn} onClick={commands["insert-frame"]}>F5 Insert Frame</button>
        <button data-testid="remove-frames" style={btn} onClick={commands["remove-frames"]}>⇧F5 Remove Frames</button>
        <button data-testid="insert-keyframe" style={btn} onClick={commands["insert-keyframe"]}>F6 Keyframe</button>
        <button data-testid="blank-keyframe" style={btn} onClick={commands["blank-keyframe"]}>F7 Blank</button>
        <button data-testid="clear-keyframe" style={btn} onClick={commands["clear-keyframe"]}>⇧F6 Clear</button>
        <button data-testid="copy-frames" style={btn} onClick={() => copyFramesCmd(false)} title="Copy the selected frames (⌥⌘C, or ⌘C after clicking in the timeline)">Copy frames</button>
        <button data-testid="cut-frames" style={btn} onClick={() => copyFramesCmd(true)} title="Cut the selected frames: copied, then left empty (⌥⌘X)">Cut frames</button>
        <button data-testid="paste-frames" style={btn} disabled={!hasFrames} onClick={() => pasteFramesCmd(false)} title="Paste the copied frames at the selected frame; they replace what is there (⌥⌘V; ⌘⇧V pastes them back where they came from)">Paste frames</button>
        <button data-testid="copy-part" style={btn} onClick={copyPart}>⌘C Copy part</button>
        <button data-testid="paste-part" style={btn} onClick={() => void pastePart()}>⌘V Paste as layer</button>
        <button data-testid="swap-part" style={btn} onClick={() => void swapPart()}>⇄ Swap with copied part</button>
        <button data-testid="add-from-library" style={btn} title="New layer above the picked one: a symbol of this file's library, a picture, or a picture file from your computer"
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setLibFilter(""); setLibMenu((open) => (open ? null : { x: r.left, y: r.bottom + 4 })); }}>＋ Layer from library</button>
        <button data-testid="point-mode" style={{ ...btn, background: pointMode ? "#cfe3ff" : undefined }} aria-pressed={pointMode} title="Point editing (A): select a drawn shape, then drag its anchor points and curve handles; ⇧-click or a box selects several, Delete removes them, double-click an edge adds one, ⌥-click switches corner / curve" onClick={togglePointMode}>A Edit points</button>
        <button data-testid="delete-layer" style={btn} onClick={deleteSelected}>⌫ Delete layer</button>
        <button data-testid="duplicate-layer" style={btn} onClick={duplicateSelected} title="A copy of the picked layer (or the layers of the selected parts), just above it">⧉ Duplicate layer</button>
        <button data-testid="undo" data-steps={hist.past.length} style={btn} onClick={doUndo} disabled={!sceneHistory && !hist.past.length}>Undo</button>
        <button data-testid="redo" style={btn} onClick={doRedo} disabled={!sceneHistory && !hist.future.length}>Redo</button>
        <label style={{ font: "12px system-ui" }}><input type="checkbox" checked={allLayers} onChange={(e) => setAllLayers(e.target.checked)} /> all layers</label>
        <button style={btn} onClick={() => setPlaying((p) => !p)}>{playing ? "Pause" : "Play"}</button>
        {!embedded && <button data-testid="save" style={btn} onClick={download}>Save edits</button>}
        {!embedded && <label style={{ font: "12px system-ui" }}>Open edits: <input type="file" accept=".json" onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} /></label>}
        <span data-testid="note" style={{ font: "12px system-ui" }}>{note || outsideNote}</span>
      </div>
  );
  /** The stage's border (none in place: the canvas lies exactly over the scene's). */
  const edge = embedded ? 0 : 1;
  const stageEl = (
        <div style={{ position: "relative", width: stageCss.w + edge * 2, height: stageCss.h + edge * 2, flex: "none" }} onPointerUpCapture={showPickedAgain}>
        <canvas data-testid="stage" className={stageTool?.kind === "bucket" ? "cb-bucket-cursor" : undefined} data-engine-paints={engineOwns ? "on" : "off"} ref={canvas} width={canvasW} height={canvasH} style={{ border: embedded ? "none" : "1px solid #ccc", display: "block", width: stageCss.w, height: stageCss.h, touchAction: "none", cursor: panning ? "grabbing" : embedded && spaceHeld ? "grab" : embedded && zoomTool ? "zoom-in" : stageTool?.kind === "erase" && !rigging ? "none" : stageTool?.kind === "cut" ? CURSORS.scissors : colourPick ? "crosshair" : anchorTool ? CURSORS[anchorTool === "add" ? "pen-add" : anchorTool === "delete" ? "pen-delete" : "pen-convert"] : drawTool && toolCursor ? toolCursor : transformTool === "rotate" && handleModel ? ROTATE_CURSOR : transformTool && handleModel ? "crosshair" : drag?.kind === "part" && drag.copies?.length ? "copy" : drag?.kind === "part" || drag?.kind === "point" ? "grabbing" : drag?.kind === "box" ? "crosshair" : "default" }}
          onPointerDown={onStageDown} onPointerMove={onStageMove} onPointerUp={onStageUp} onPointerCancel={onStageUp} onDoubleClick={onStageDouble} onContextMenu={onStageContext}
          onPointerLeave={() => toolInput.current?.leave()} />
        {zoomBox && typeof document !== "undefined" && createPortal(<div className="cb-selection-marquee" data-testid="zoom-box" style={{ position: "fixed", ...zoomBox }} aria-hidden="true" />, document.body)}
        {(drawTool ? !anchorTool || keepsDirect : keepsDirect) && canvas.current && base && (() => {
          // The scene's drawing tools over the open level: their layer is drawn in level units, placed as the canvas draws the level.
          const el = canvas.current, v = viewOf(el.width, el.height), k = stageCss.w / el.width, m = v.m;
          const toWorld = (cx: number, cy: number) => { const p = levelPoint(cx, cy) || [0, 0]; return { x: p[0], y: p[1] }; };
          return (
            <div data-testid="draw-layer" style={{ position: "absolute", left: edge, top: edge, width: stageCss.w, height: stageCss.h, overflow: "hidden", zIndex: 20, pointerEvents: "none" }}>
              <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformOrigin: "0 0", transform: `matrix(${m[0] * k},${m[1] * k},${m[2] * k},${m[3] * k},${m[4] * k},${m[5] * k})` }}>
                {!drawTool || drawTool.mode === "direct" || keepsDirect
                  ? <DirectOverlay width={1} height={1} zoom={v.s * k} clientToWorld={toWorld} drawings={nativeDrawings} selectedIds={directIds} onSelectIds={(ids) => { setDirectIds(ids); if (!ids.length) { setElIndex(null); setOthers([]); } }}
                      onEdit={(id, paths) => { queueEdit(id, paths); if (!paths && cutting) dropCutPick(); }} onLive={setDirectLive} onCopy={copyShapes} forwardClicks={false} hitShape={hitShape} covered={covered} inputRef={keepsDirect ? undefined : toolInput} onCursor={setToolCursor}
                      onMoveMany={(moves) => moves.forEach((mv) => { const d = nativeDrawings.find((item) => item.id === mv.id); if (d) queueEdit(mv.id, (d.paths || []).map((path) => ({ ...path, anchors: path.anchors.map((a) => shiftAnchor(a, mv.x, mv.y)) }))); })} />
                  : <PenOverlay mode={drawTool.mode} width={1} height={1} zoom={v.s * k} clientToWorld={toWorld} drawings={[]} selectedId={null}
                      strokeColor={drawTool.penStyle.strokeColor} strokeWidth={drawTool.penStyle.strokeWidth} smooth={drawTool.penStyle.smooth} pencil={drawTool.penStyle.pencil}
                      onSelect={() => undefined} onMode={drawTool.onMode} onCreate={(anchors, closed) => addDrawn(drawTool.build({ anchors, closed }))}
                      smoothTarget={smoothTarget?.item ?? null}
                      onEdit={(id, paths) => { const split = smoothSplit(id, paths); if (split) Object.entries(split).forEach(([ref, list]) => queueEdit(ref, list)); }}
                      onLive={(next) => setDirectLive(next ? smoothSplit(next.id, next.paths) : null)}
                      shapePaths={drawTool.shapePaths} shapeDrag={drawTool.shapeDrag} onShape={(box) => addDrawn(drawTool.build({ box }))} onShapeClick={() => undefined} fillColor={drawTool.penStyle.fillColor} brush={drawTool.penStyle.brush} inputRef={toolInput} onCursor={setToolCursor} />}
              </div>
            </div>
          );
        })()}
        {handleModel && canvas.current && !drawTool && !keepsDirect && !rigging && (() => {
          // The box follows a drag in progress (the preview), the handles sit on it.
          const el = canvas.current, v = viewOf(el.width, el.height), k = stageCss.w / el.width;
          const G = drag?.kind === "handle" && drag.preview ? (() => { const h = drag.held[0], now = drag.preview!.get(h.layer); const m = now && resolveElements(now, frame)[h.el]?.m; return m ? mulM(m, invertM(h.m)) : null; })() : null;
          const frameNow = G ? mulM(G, handleModel.frame) : handleModel.frame;
          const toCss = (p: [number, number]): [number, number] => { const [x, y] = onCanvas(v, p); return [edge + x * k, edge + y * k]; };
          const corners = cornersOf(frameNow, handleModel.box).map(toCss);
          const at = (f: [number, number]) => toCss(applyM(frameNow, [handleModel.box.x0 + f[0] * (handleModel.box.x1 - handleModel.box.x0), handleModel.box.y0 + f[1] * (handleModel.box.y1 - handleModel.box.y0)]));
          const centre: [number, number] = [(corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2];
          const pivotNow = drag?.kind === "pivot" && drag.preview ? (() => { const e2 = resolveElements(drag.preview!.get(drag.layer)!, frame)[drag.el]; return e2?.k === "instance" ? toCss(applyM(e2.m, e2.pivot)) : null; })() : null;
          const pivot = pivotNow ?? toCss(G ? applyM(G, handleModel.pivot) : handleModel.pivot);
          // The scene's Illustrator box (lib/boxLook): a thin blue line, small white squares, the curved-arrow rotate zone round each corner,
          // skew strips along the edges, every cursor turned with the box as it lies on screen; one part shows Animate's hollow transformation point.
          // One real screen pixel for the line and the squares' edge; squares and line land on whole screen pixels so they stay sharp.
          const hair = hairline(density), snapLine = (n: number) => (Math.round(n * density - 0.5) + 0.5) / density;
          const snapSquare = (n: number) => Math.round((n - BOX_SQUARE / 2) * density) / density;
          const square: React.CSSProperties = { position: "absolute", width: BOX_SQUARE, height: BOX_SQUARE, background: "#fff", border: `${hair}px solid ${BOX_BLUE}`, boxSizing: "border-box", touchAction: "none" };
          const edges: Array<[Handle, number, number]> = [["skew-n", 0, 1], ["skew-e", 1, 2], ["skew-s", 2, 3], ["skew-w", 3, 0]];
          const degreesTo = (x: number, y: number) => (Math.atan2(y - centre[1], x - centre[0]) * 180) / Math.PI;
          return (
            <div data-testid="handles" className="cb-pose-box" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              <svg width={stageCss.w + 2} height={stageCss.h + 2} style={{ position: "absolute", inset: 0, overflow: "visible" }} aria-hidden="true">
                <polygon points={corners.map((p) => `${snapLine(p[0])},${snapLine(p[1])}`).join(" ")} fill="none" stroke={BOX_BLUE} strokeWidth={hair} />
              </svg>
              {/* With the Scale tool a press anywhere scales, on the box's edges and corners too (they turn, slant or stretch with Select). */}
              {transformTool !== "scale" && edges.map(([name, a, b]) => {
                const [x0, y0] = corners[a], [x1, y1] = corners[b], len = Math.hypot(x1 - x0, y1 - y0), along = Math.atan2(y1 - y0, x1 - x0);
                return <i key={name} data-testid={`handle-${name}`} title="Skew: drag along this edge" onPointerDown={beginHandle(name)} onPointerMove={moveHandle} onPointerUp={onStageUp}
                  style={{ position: "absolute", left: (x0 + x1) / 2, top: (y0 + y1) / 2, width: Math.max(0, len - BOX_ROTATE_ZONE), height: BOX_SKEW_STRIP, transform: `translate(-50%, -50%) rotate(${along}rad)`, pointerEvents: "auto", touchAction: "none", cursor: skewCursorAlong((along * 180) / Math.PI) }} />;
              })}
              {transformTool !== "scale" && (["nw", "ne", "se", "sw"] as const).map((name) => {
                const [x, y] = at(HANDLE_AT[name]), ox = x - centre[0], oy = y - centre[1], ol = Math.hypot(ox, oy) || 1;
                return <i key={`turn-${name}`} data-testid={`handle-rotate-${name}`} title="Rotate (Shift: 15° steps)" onPointerDown={beginHandle("rotate")} onPointerMove={moveHandle} onPointerUp={onStageUp}
                  style={{ position: "absolute", left: x + (ox / ol) * 4, top: y + (oy / ol) * 4, width: BOX_ROTATE_ZONE, height: BOX_ROTATE_ZONE, marginLeft: -BOX_ROTATE_ZONE / 2, marginTop: -BOX_ROTATE_ZONE / 2, pointerEvents: "auto", touchAction: "none", cursor: ROTATE_CURSOR }} />;
              })}
              {(Object.keys(HANDLE_AT) as Handle[]).map((name) => {
                const [x, y] = at(HANDLE_AT[name]);
                return <i key={name} data-testid={`handle-${name}`} title="Scale (Shift on a corner: keep the shape; Alt: from the transformation point)" onPointerDown={beginHandle(name)} onPointerMove={moveHandle} onPointerUp={onStageUp}
                  style={{ ...square, left: snapSquare(x), top: snapSquare(y), pointerEvents: transformTool === "scale" ? "none" : "auto", cursor: resizeCursorAt(degreesTo(x, y)) }} />;
              })}

              {(handleModel.single || (handleModel.groupKey && (handleModel.parts.length > 1 || transformTool || groupPivot?.key === handleModel.groupKey))) && <i data-testid="handle-pivot" title="Transformation point: drag to move where this part turns and scales from; double-click to put it back in the middle" onPointerDown={beginPivot} onPointerMove={moveHandle} onPointerUp={onStageUp} onDoubleClick={resetPivot}
                style={{ position: "absolute", left: pivot[0], top: pivot[1], width: PIVOT_GRAB, height: PIVOT_GRAB, marginLeft: -PIVOT_GRAB / 2, marginTop: -PIVOT_GRAB / 2, display: "grid", placeItems: "center", pointerEvents: "auto", touchAction: "none", cursor: "move" }}>
                {/* Adobe Animate's transformation point: a small hollow ring; the wider invisible square round it takes the drag. */}
                <i style={{ display: "block", ...pivotRingStyle(density), pointerEvents: "none" }} />
              </i>}
              {/* Swap (Swap.svg): the round button just right of the picked part's box. */}
              {swap && !drag && (handleModel.single ? handleModel.single.part.k === "instance" : pickedArms().parts.length > 1) && (() => {
                const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
                const single = handleModel.single, part = single?.part, left = Math.max(...xs) + 14, top = (Math.min(...ys) + Math.max(...ys)) / 2 - 15;
                const linked = part?.k === "instance" && part.swapLinked === true;
                const toggleLink = () => {
                  if (!base || !single || part?.k !== "instance") return;
                  const layers = base.layers.map((l, i) => {
                    if (i !== single.layer) return l;
                    const next = setSwapLinked(l, part.item, !linked);
                    return linked ? next : levelLinked(next, frame, single.el, fileLayerAt(i), true);
                  });
                  const map = new Map(working);
                  map.set(symbol, { ...base, layers, length: lengthOf(layers) });
                  setHist((h) => commit(h, map));
                  say(linked ? "Unlinked: a move now changes only the keyframe it is made on" : "Linked: every keyframe of its layer now matches this one, and moving, turning or scaling the part on one frame does it on all of them (⌘Z undoes it)");
                };
                return <>
                  <SwapIcon className="cb-swap-on-part" style={{ left, top }} onClick={openSwap} />
                  {/* A swapped part: the chain links it across its layer's keyframes (on after a swap). */}
                  {part?.k === "instance" && part.swapLinked !== undefined && (
                    <button type="button" className={`cb-swap-link ${linked ? "on" : ""}`} style={{ left: left + 4, top: top + 32 }} aria-pressed={linked}
                      title={linked ? "Linked: a move, turn or scale of this part on one frame is made on every keyframe of its layer. Click to unlink (fix one frame on its own)." : "Not linked: each keyframe on its own. Click to link: every keyframe is matched to this one, and a change on one frame is then made on all."}
                      onPointerDown={(event) => { event.stopPropagation(); event.preventDefault(); }} onClick={(event) => { event.stopPropagation(); toggleLink(); }}>
                      <svg viewBox="0 0 24 24" aria-hidden="true">{linked
                        ? <g fill="none" strokeWidth="2.2" strokeLinecap="round"><path d="M10 14a4.2 4.2 0 0 0 6 0l3-3a4.2 4.2 0 0 0-6-6l-1 1" /><path d="M14 10a4.2 4.2 0 0 0-6 0l-3 3a4.2 4.2 0 0 0 6 6l1-1" /></g>
                        : <g fill="none" strokeWidth="2.2" strokeLinecap="round"><path d="M13.5 6.5l.5-.5a4.2 4.2 0 0 1 6 6l-2 2" /><path d="M10.5 17.5l-.5.5a4.2 4.2 0 0 1-6-6l2-2" /><path d="M9 3v2.5M3 9h2.5M15 21v-2.5M21 15h-2.5" /></g>}</svg>
                    </button>
                  )}
                </>;
              })()}
            </div>
          );
        })()}
        </div>
  );
  const sideEl = () => (
        <div style={{ font: "12px system-ui", minWidth: 240 }}>
          <div><b>frame {frame + 1}</b> of {length}{range[1] > range[0] ? ` (selected ${range[0] + 1}–${range[1] + 1})` : ""} · layer {shown?.layers[layerIndex]?.name || "—"}</div>
          <div style={{ marginTop: 6 }}>Parts here:</div>
          {parts.map((p, i) => (
            <div key={i}>
              <button style={{ ...btn, background: i === elIndex ? "#ffd7ee" : undefined }} onClick={() => setElIndex(i)}>#{i + 1} {p.k === "instance" ? short(p.item) : p.k}</button>
              {p.k === "instance" && i === elIndex && doc.symbols.has(p.item) && <button style={btn} onClick={() => setStack((s) => [...s, { item: p.item, m: [...p.m] as Matrix, at: { frame, layer: layerIndex, el: i } }])}>Step into</button>}
            </div>
          ))}
          {tween && (
            <div data-testid="native-ease" style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <span title={`${tween.tween === "shape" ? "Shape" : "Classic"} tween, frames ${tween.i + 1}–${tween.i + tween.d}`}>{tween.tween === "shape" ? "Shape" : "Classic"} tween {tween.i + 1}–{tween.i + tween.d} · Ease</span>
              <EaseControl key={`${symbol}:${layerIndex}:${tween.i}`} value={easeNumber(tween.ease) ?? 0}
                onCommit={(value) => setTweenEase(easeOfNumber(value))}
                onPreview={(value) => setEasePreview(value == null ? null : { layer: layerIndex, at: tween.i, value })} />
              {easeNumber(tween.ease) == null && !easePreview && <em data-testid="native-ease-custom">custom ease</em>}
              {fileTween && !sameEase(fileTween.ease, tween.ease) && <button data-testid="native-ease-reset" style={btn} onClick={() => setTweenEase(fileTween.ease)} title={`Back to the file's ${easeWords(fileTween.ease)}`}>Reset</button>}
            </div>
          )}
          {part && partProps && shown?.layers[layerIndex]?.locked && <div data-testid="native-locked" style={{ marginTop: 8, color: "#777" }}>🔒 Layer {shown.layers[layerIndex].name} is locked: unlock it (padlock beside its name) to change its parts.</div>}
          {part && partProps && !shown?.layers[layerIndex]?.locked && (
            <div data-testid="native-props" style={{ marginTop: 8, lineHeight: "26px" }}>
              <div><b>Properties</b> <span style={{ color: "#777" }}>({part.k === "instance" ? short(part.item) : part.k === "shape" ? "drawn shape" : "picture"}; X / Y is its transformation point)</span></div>
              <PropField id="x" label="X" value={partProps.x} decimals={1} onChange={(x) => setPartValue({ x })} />
              <PropField id="y" label="Y" value={partProps.y} decimals={1} onChange={(y) => setPartValue({ y })} />
              <br />
              <PropField id="w" label="W" unit="%" value={partProps.w} decimals={1} onChange={(w) => setPartValue({ w })} />
              <PropField id="h" label="H" unit="%" value={partProps.h} decimals={1} onChange={(h) => setPartValue({ h })} />
              <br />
              <PropField id="rotation" label="Rotate" unit="°" value={partProps.rotation} decimals={1} onChange={(rotation) => setPartValue({ rotation })} />
              <PropField id="skew" label="Skew" unit="°" value={partProps.skew} decimals={1} onChange={(skew) => setPartValue({ skew })} />
              {part.k === "instance" && <><br /><PropField id="alpha" label="Opacity" unit="%" value={(part.alpha ?? 1) * 100} decimals={0} min={0} max={100} onChange={(v) => setPartValue({ alpha: Math.round(v * 10) / 1000 })} /></>}
            </div>
          )}
          {embedded ? <details style={{ marginTop: 8, color: "#555" }}><summary style={{ cursor: "pointer" }}>How to…</summary>Click a part on the stage, drag to move (or drag a number in its Properties left / right, or click it and type); its box scales from the squares (Shift on a corner keeps the shape, Alt scales from the transformation point), rotates just outside a corner (Shift: 15° steps), skews along an edge; drag the round transformation point to move it (double-click: back to the middle); arrow keys nudge 1 (Shift 10); A (or Edit points, or Direct select on the tool rail) shows the anchor points of a drawn shape (double-click a symbol to step into it first): drag one, or a curve handle, to reshape it; ⇧-click or drag a box to select several (they move together, arrow keys nudge them, Delete removes them); double-click an edge to add a point; ⌥-click a point to switch it between corner and curve; Delete removes its layer, the dot beside a layer hides it, the padlock locks it, double-click a layer's name to rename it; ⇧-click adds or removes a part, drag a box on empty stage to select every part it touches (they move together); double-click a symbol to step into it (double-click empty stage steps out). drag a keyframe in the timeline to move it, ⌥-drag to drop a copy (onto any layer); Copy / Cut / Paste frames (⌥⌘C / ⌥⌘X / ⌥⌘V, ⌘⇧V back in place) work on the selected frames; click inside a tween to change its Ease (drag the number, or double-click to type). ⇧-click extends the frame selection. , and . step frames.</details> : <div style={{ marginTop: 6, color: "#666" }}>Click a part on the stage, drag to move (or drag a number in its Properties left / right, or click it and type); its box scales from the squares (Shift on a corner keeps the shape, Alt scales from the transformation point), rotates just outside a corner (Shift: 15° steps), skews along an edge; drag the round transformation point to move it (double-click: back to the middle); arrow keys nudge 1 (Shift 10); A (or Edit points, or Direct select on the tool rail) shows the anchor points of a drawn shape (double-click a symbol to step into it first): drag one, or a curve handle, to reshape it; ⇧-click or drag a box to select several (they move together, arrow keys nudge them, Delete removes them); double-click an edge to add a point; ⌥-click a point to switch it between corner and curve; Delete removes its layer, the dot beside a layer hides it, the padlock locks it, double-click a layer's name to rename it; ⇧-click adds or removes a part, drag a box on empty stage to select every part it touches (they move together); double-click a symbol to step into it (double-click empty stage steps out). drag a keyframe in the timeline to move it, ⌥-drag to drop a copy (onto any layer); Copy / Cut / Paste frames (⌥⌘C / ⌥⌘X / ⌥⌘V, ⌘⇧V back in place) work on the selected frames; click inside a tween to change its Ease (drag the number, or double-click to type). ⇧-click extends the frame selection. , and . step frames.</div>}
        </div>
        );
  const libMenuEl = () => (
      libMenu && (
        <>
          <div className="cb-symbol-lib-shade" onPointerDown={() => setLibMenu(null)} />
          <div className="cb-frame-menu cb-symbol-lib" role="menu" data-testid="native-library" style={{ left: libMenu.x, top: libMenu.y }}>
            <input autoFocus value={libFilter} onChange={(e) => setLibFilter(e.target.value)} placeholder="Find a symbol or picture" aria-label="Find a symbol or picture"
              onKeyDown={(e) => { if (e.key === "Escape") setLibMenu(null); e.stopPropagation(); }} />
            <div className="cb-symbol-lib-list">
              {libraryNames.filter((name) => readable(name).toLowerCase().includes(libFilter.toLowerCase()) || name.toLowerCase().includes(libFilter.toLowerCase())).slice(0, 300).map((name) => (
                <button key={name} type="button" role="menuitem" data-symbol={name} title={name} onClick={() => { setLibMenu(null); addSymbolLayer(name); }}>{readable(name)}</button>
              ))}
              {!libraryNames.length && <span className="cb-symbol-lib-empty">No symbols in this file&apos;s library.</span>}
            </div>
            <label className="cb-symbol-lib-upload">
              Upload a picture…
              <input data-testid="native-upload-picture" type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) { setLibMenu(null); void addPictureLayer({ file, name: file.name }); } }} />
            </label>
            <PoseLibraryPictures filter={libFilter} onPick={(item: MediaLibraryItem) => { setLibMenu(null); void addPictureLayer({ url: item.url, name: item.name }); }} />
          </div>
        </>
      )
  );
  const timelineEl = () => (
      shown && (
        <div style={{ overflowX: "auto", border: "1px solid #ccc", maxWidth: 1100 }} data-testid="timeline">
          <div style={{ display: "flex" }}>
            <div style={{ width: 170, flex: "none" }} />
            <div style={{ position: "relative", height: 16, width: length * CELL + 40 * CELL, font: "9px system-ui" }}>
              {Array.from({ length: Math.ceil(length / 5) + 8 }, (_, i) => <span key={i} style={{ position: "absolute", left: i * 5 * CELL + 1 }}>{i * 5 + 1}</span>)}
            </div>
          </div>
          {shown.layers.map((layer, index) => (
            <div key={index} style={{ display: "flex", height: ROW, borderTop: "1px solid #e4e4e4", background: index === layerIndex ? "#f4f8ff" : undefined }}>
              <div style={{ width: 170, flex: "none", font: "12px system-ui", padding: "4px 6px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                <button data-testid={`eye-${index}`} title={layer.off ? "Show layer" : "Hide layer"} aria-pressed={!layer.off} style={{ ...btn, padding: "0 4px", marginRight: 2, opacity: layer.off ? 0.4 : 1 }} onClick={() => toggleEye(index)}>{layer.off ? "○" : "●"}</button>
                <button data-testid={`lock-${index}`} title={layer.locked ? "Unlock layer" : "Lock layer (its parts cannot be picked or changed on the stage)"} aria-pressed={!!layer.locked} style={{ ...btn, padding: "0 3px", marginRight: 4, opacity: layer.locked ? 1 : 0.35 }} onClick={() => toggleLock(index)}>{layer.locked ? "🔒" : "🔓"}</button>
                {renaming === index
                  ? <input data-testid={`rename-${index}`} autoFocus defaultValue={layer.name} aria-label="Layer name" style={{ width: 90, font: "12px system-ui" }} onFocus={(e) => e.target.select()}
                      onBlur={(e) => commitRename(index, e.target.value)}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setRenaming(null); }} />
                  : <span data-testid={`layer-name-${index}`} title="Double-click to rename" onDoubleClick={() => setRenaming(index)} style={{ opacity: layer.off ? 0.5 : 1 }}>{layer.type !== "normal" ? `[${layer.type}] ` : ""}{layer.name}</span>}
              </div>
              <div style={{ position: "relative", width: length * CELL + 40 * CELL, touchAction: "none" }} data-layer={index} onPointerDown={(e) => onRowDown(e, index)} onPointerMove={onRowMove} onPointerUp={onRowUp}>
                {layer.frames.map((k) => {
                  const moving = drag?.kind === "key" && !drag.copy && drag.layer === index && drag.from === k.i;
                  const left = (moving ? drag.to : k.i) * CELL;
                  return (
                    <div key={k.i} data-key={`${index}:${k.i}`} title={`Frame ${k.i + 1}${k.d > 1 ? `–${k.i + k.d}` : ""}${k.tween ? ` · ${k.tween === "shape" ? "shape" : "classic"} tween, ${easeWords(k.ease)}` : ""}`} style={{ position: "absolute", left, top: 2, height: ROW - 5, width: k.d * CELL - 1, boxSizing: "border-box", border: "1px solid #777", opacity: moving ? 0.6 : 1,
                      background: k.tween === "shape" ? "#bfe8bf" : k.tween ? "#d9c8f0" : k.elements.length ? "#e8e8e8" : "#fff" }}>
                      <div style={{ width: 6, height: 6, borderRadius: 3, margin: "2px 0 0 2px", background: k.elements.length ? "#222" : "#fff", border: "1px solid #222" }} />
                    </div>
                  );
                })}
                {drag?.kind === "key" && drag.copy && drag.toLayer === index && (drag.to !== drag.from || drag.toLayer !== drag.layer) && (
                  <div data-testid="key-copy-ghost" style={{ position: "absolute", left: drag.to * CELL, top: 2, height: ROW - 5, width: drag.d * CELL - 1, boxSizing: "border-box", border: "1px dashed #1a73e8", background: "rgba(26,115,232,.15)", pointerEvents: "none" }} />
                )}
                <div style={{ position: "absolute", left: frame * CELL, top: 0, width: CELL, height: ROW, border: "1px solid #e5007d", boxSizing: "border-box", pointerEvents: "none" }} />
              </div>
            </div>
          ))}
        </div>
      )
  );
  // ---- In place: the scene editor's own timeline panel (components/Timeline.tsx through PoseTimeline), the one timeline of scene and pose. It shows this
  // native timeline as it is (nothing laid over it) and its commands run on the native timeline here.
  const original = doc.symbols.get(symbol)?.timeline;
  const panelSymbol = useMemo(() => (shown ? flaSymbolOf(shown, { name: symbol, js: renderer.classOfItem(symbol), fps, original, classOf: (item) => renderer.classOfItem(item) }) : null),
    [shown, symbol, renderer, fps, original]);
  const say = useCallback((text: string) => { setNote(text); onNotice?.(text); }, [onNotice]);

  // ---- Auto rig (lib/rig): the open level's parts, named on the stage.
  const [rigPick, setRigPick] = useState<string | null>(null);
  const [rigOver, setRigOver] = useState<string | null>(null);
  /** The part (its place) whose inner symbols are open as a branch of tags beside it. Their tags' keys start with IN. */
  const [rigBranch, setRigBranch] = useState<string | null>(null);
  const IN = "in:"; // in:<0: the part itself, 1: the one on the other side>:<place>
  const closeBranch = () => { setRigBranch(null); setRigPick((key) => (key?.startsWith(IN) ? null : key)); setRigOver((key) => (key?.startsWith(IN) ? null : key)); setRigAsk((list) => list.filter((ask) => ask.symbol === symbol)); };
  /** Parts that may be the other side of a named one: asked about one by one. */
  const [rigAsk, setRigAsk] = useState<Array<{ symbol: string; place: string; name: string; question?: string }>>([]);
  useEffect(() => { setRigPick(null); setRigOver(null); setRigBranch(null); setRigAsk([]); if (rigging) { setElIndex(null); setOthers([]); setPlaying(false); } }, [symbol, rigging]);

  useEscClose(rigging, () => rig?.onExit());
  useEscClose(rigging && stack.length > 1, () => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)));
  useEscClose(rigging && Boolean(rigBranch), closeBranch);
  useEscClose(rigAsk.length > 0, () => setRigAsk((list) => list.slice(1)));
  type RigPart = { layer: number; el: number; item: string; place: string; inside: number; box: PartBox; x: number; y: number; /** The symbol whose parts are inside (through wrappers). */ inner?: string };
  /** One part of the open level alone, on `ctx` with `m` (the level -> its pixels): the yellow outline. */
  const drawPartAlone = (ctx: CanvasRenderingContext2D, part: { layer: number; el: number }, m: Matrix, of: Timeline | undefined = base, at = frame) => {
    const layer = of?.layers[part.layer], state = layer && layerStateAt(layer, at), element = layer && resolveElements(layer, at)[part.el];
    if (!of || !layer || !state || !element) return;
    renderer.overrides.clear();
    for (const [name, timeline] of working) renderer.overrides.set(name, timeline);
    ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
    renderer.drawTimeline(ctx, { name: "", layers: [{ ...layer, parent: null, type: "normal", frames: [{ i: state.key.i, d: state.key.d, elements: [element as FlaElement] }] }], length: of.length }, at);
  };
  const rigTimelineOf = (item: string) => working.get(item) ?? doc.symbols.get(item)?.timeline;
  /** Into a placed part, through its wrappers (a symbol holding only one symbol, lib/rig unwrap): each level stepped through, and the last. */
  const rigInto = (element: FlaElement | undefined, offset: number) => {
    const levels: Array<{ item: string; m: Matrix; timeline: Timeline; frame: number; at?: { frame: number; layer: number; el: number } }> = [];
    let el = element, off = offset, at: { frame: number; layer: number; el: number } | undefined;
    for (let n = 0; n < 8 && el && el.k === "instance"; n += 1) {
      const timeline = rigTimelineOf(el.item);
      if (!timeline) break;
      const f = innerFrame(el, off, timeline.length);
      levels.push({ item: el.item, m: [...el.m] as Matrix, timeline, frame: f, at });
      if (!wrappedOf(rigTimelineOf, el.item)) break;
      const li = timeline.layers.findIndex((l) => l.type !== "folder" && l.type !== "guide" && resolveElements(l, f).length);
      if (li < 0) break;
      el = resolveElements(timeline.layers[li], f)[0];
      off = layerStateAt(timeline.layers[li], f)?.offset ?? 0;
      at = { frame: f, layer: li, el: 0 };
    }
    return levels;
  };
  /** The parts of a level (`item`, its timeline at `at`): where each is, and a point of it that shows (for its tag's arrow). Found by drawing them small. */
  const rigPartsOf = (item: string, timeline: Timeline, at: number): RigPart[] => {
    const found = partsAt(timeline, at);
    renderer.overrides.clear();
    for (const [name, tl] of working) renderer.overrides.set(name, tl);
    // Wherever it lies (a pose may reach far from its registration point), roughly first.
    const rough = inkBox((scratch) => renderer.drawSymbol(scratch as unknown as CanvasRenderingContext2D, item, at), { x0: -6000, y0: -6000, x1: 6000, y1: 6000 });
    if (!rough) return [];
    const ink = { x: rough.x - 24, y: rough.y - 24, w: rough.w + 48, h: rough.h + 48 };
    const s = 260 / Math.max(ink.w, ink.h), w = Math.ceil(ink.w * s) + 4, h = Math.ceil(ink.h * s) + 4;
    const probe = new OffscreenCanvas(w, h), ctx = probe.getContext("2d", { willReadFrequently: true })! as unknown as CanvasRenderingContext2D;
    const owner = new Int16Array(w * h).fill(-1);
    const boxes = new Map<number, PartBox>();
    /** One part alone. */
    const drawAlone = (part: { layer: number; el: number }, m: Matrix) => {
      const layer = timeline.layers[part.layer], state = layer && layerStateAt(layer, at), element = layer && resolveElements(layer, at)[part.el];
      if (!layer || !state || !element) return;
      renderer.overrides.clear();
      for (const [name, tl] of working) renderer.overrides.set(name, tl);
      ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
      renderer.drawTimeline(ctx, { name: "", layers: [{ ...layer, parent: null, type: "normal", frames: [{ i: state.key.i, d: state.key.d, elements: [element as FlaElement] }] }], length: timeline.length }, at);
    };
    for (let n = found.length - 1; n >= 0; n -= 1) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawAlone(found[n], [s, 0, 0, s, 2 - ink.x * s, 2 - ink.y * s]);
      const data = ctx.getImageData(0, 0, w, h).data;
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let p = 0; p < w * h; p += 1) if (data[p * 4 + 3] > 60) {
        owner[p] = n;
        const x = p % w, y = (p / w) | 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 >= 0) boxes.set(n, { x0, y0, x1: x1 + 1, y1: y1 + 1 });
    }
    const level = (x: number, y: number) => [(x - 2) / s + ink.x, (y - 2) / s + ink.y];
    return found.flatMap((part, n) => {
      const box = boxes.get(n);
      if (!box) return [];
      const mine: number[] = [];
      for (let y = box.y0; y < box.y1; y += 1) for (let x = box.x0; x < box.x1; x += 1) if (owner[y * w + x] === n) mine.push(y * w + x);
      let cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
      if (mine.length) {
        const mx = mine.reduce((sum, p) => sum + (p % w), 0) / mine.length, my = mine.reduce((sum, p) => sum + ((p / w) | 0), 0) / mine.length;
        let best = Infinity;
        for (const p of mine) { const d = (p % w - mx) ** 2 + (((p / w) | 0) - my) ** 2; if (d < best) { best = d; cx = (p % w) + 0.5; cy = ((p / w) | 0) + 0.5; } }
      }
      const layer = timeline.layers[part.layer];
      // Its own parts (a wrapper is seen through: its one symbol is no part of its own).
      const last = rigInto(resolveElements(layer, at)[part.el], layerStateAt(layer, at)?.offset ?? 0).pop();
      const inside = last ? partsAt(last.timeline, last.frame).length : 0;
      const [x, y] = level(cx, cy), [x0, y0] = level(box.x0, box.y0), [x1, y1] = level(box.x1, box.y1);
      return [{ ...part, inside, inner: last?.item, box: { x0, y0, x1, y1 }, x, y }];
    });
  };
  /** The parts of the open level. */
  const rigParts = useMemo((): RigPart[] => (!rigging || !base || playing ? [] : rigPartsOf(symbol, base, frame)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rigging, base, frame, playing, working, doc, renderer, symbol]);
  /** What is inside a part, as a branch: its symbol (through wrappers), where that lies in the open level, and its parts. */
  const branchOf = (part: RigPart | undefined) => {
    const layer = part && base?.layers[part.layer];
    if (!part || !layer) return null;
    const levels = rigInto(resolveElements(layer, frame)[part.el], layerStateAt(layer, frame)?.offset ?? 0), last = levels[levels.length - 1];
    if (!last) return null;
    return { part, levels, symbol: last.item, timeline: last.timeline, frame: last.frame, m: levels.reduce((outer: Matrix, level) => mulM(outer, level.m), [1, 0, 0, 1, 0, 0] as Matrix), parts: rigPartsOf(last.item, last.timeline, last.frame) };
  };
  /** The same part on the other side of the body ("Right Shoulder" → "Left Shoulder"), when it has symbols inside too: by name, else (no
   *  name yet) by where it is. */
  const mateOf = (part: RigPart): RigPart | undefined => {
    const nameOf = (one: RigPart) => poseNames?.part(symbol, one.place, one.item) ?? "";
    const other = oppositeName(nameOf(part))?.toLowerCase();
    let mate = other ? rigParts.find((one) => one !== part && nameOf(one).toLowerCase() === other) : undefined;
    if (!mate && (other || !rigNames?.[symbol]?.[part.place])) {
      const pair = pairsOf(rigParts.map((one) => one.box)).get(rigParts.indexOf(part)), near = pair?.sure ? rigParts[pair.other] : undefined;
      if (near && !rigNames?.[symbol]?.[near.place]) mate = near;
    }
    return mate?.inside ? mate : undefined;
  };
  const branch = useMemo(() => branchOf(rigBranch ? rigParts.find((item) => item.place === rigBranch) : undefined), [rigBranch, rigParts]); // eslint-disable-line react-hooks/exhaustive-deps
  const matePlace = branch ? mateOf(branch.part)?.place : undefined;
  const mate = useMemo(() => branchOf(matePlace ? rigParts.find((item) => item.place === matePlace) : undefined), [matePlace, rigParts]); // eslint-disable-line react-hooks/exhaustive-deps
  type Branch = NonNullable<typeof branch>;
  const branches: Branch[] = branch ? (mate ? [branch, mate] : [branch]) : [];
  /** Both sides are one symbol of the file: what is inside has one name for both. */
  const sharedInner = Boolean(branch && mate && branch.symbol === mate.symbol);
  /** Then the side placed second in the file shows its names with "copy", as Animate names a duplicate (only shown: one name is kept). */
  const copyBranch = sharedInner && branch && mate ? (rigParts.findIndex((one) => one.place === branch.part.place) > rigParts.findIndex((one) => one.place === mate.part.place) ? 0 : 1) : -1;
  /** What is typed in a "copy" tag, without its "copy". */
  const withoutCopy = (typed: string) => withoutEnding(typed).replace(/\s*\bcopy$/i, "").trim();
  const innerKey = (n: number, place: string) => `${IN}${n}:${place}`;
  /** The tag of a branch by its key. */
  const innerOf = (key: string | null | undefined) => {
    if (!key?.startsWith(IN)) return null;
    const n = Number(key[IN.length]), of = branches[n], part = of?.parts.find((one) => innerKey(n, one.place) === key);
    return of && part ? { n, of, part } : null;
  };
  /** The symbol inside the other side's part that is the same one (matchInner). */
  const innerMate = (n: number, part: RigPart): { n: number; of: Branch; part: RigPart; sure: boolean } | undefined => {
    const [a, b] = [branches[n], branches[1 - n]];
    if (!a || !b) return undefined;
    if (sharedInner) return { n: 1 - n, of: b, part: b.parts.find((one) => one.place === part.place) || part, sure: true };
    const listed = (of: Branch) => {
      const x0 = Math.min(...of.parts.map((one) => one.box.x0)), x1 = Math.max(...of.parts.map((one) => one.box.x1)), y0 = Math.min(...of.parts.map((one) => one.box.y0)), y1 = Math.max(...of.parts.map((one) => one.box.y1));
      const side = Math.max(1, x1 - x0, y1 - y0);
      return of.parts.map(({ box, place, item }) => ({ place, name: poseNames?.part(of.symbol, place, item) ?? "", spot: { x: ((box.x0 + box.x1) / 2 - (x0 + x1) / 2) / side, y: ((box.y0 + box.y1) / 2 - (y0 + y1) / 2) / side, w: (box.x1 - box.x0) / side, h: (box.y1 - box.y0) / side } }));
    };
    const found = matchInner(listed(a), listed(b)).get(a.parts.indexOf(part));
    return found ? { n: 1 - n, of: b, part: b.parts[found.other], sure: found.sure } : undefined;
  };
  /** The inner symbol of an open branch drawn at a canvas point (the top one): its tag's key. */
  const branchHit = (cx: number, cy: number): string | undefined => {
    if (!branches.length) return undefined;
    const ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })! as unknown as CanvasRenderingContext2D;
    const v = viewOf(canvasW, canvasH);
    for (const [n, of] of branches.entries()) {
      const m = mulM([1, 0, 0, 1, 0.5 - cx, 0.5 - cy], mulM(v.m, of.m));
      const hit = of.parts.find((part) => {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, 1, 1);
        drawPartAlone(ctx, part, m, of.timeline, of.frame);
        return ctx.getImageData(0, 0, 1, 1).data[3] > 60;
      });
      if (hit) return innerKey(n, hit.place);
    }
    return undefined;
  };
  // ---- Name memory (lib/nameMemory): every name given is remembered with the part's shape, for everyone; a name box offers the names of
  // parts that look like its part, and Auto Name uses one that looks almost the same.
  const [memNames, setMemNames] = useState<NameRecord[]>([]);
  useEffect(() => {
    if (!rigging) return;
    let live = true;
    void loadMemory().then((memory) => { if (live) setMemNames(memory.names); });
    const off = onMemory((memory) => setMemNames(memory.names));
    return () => { live = false; off(); };
  }, [rigging]);
  const memByKey = useMemo(() => new Map(memNames.map((record) => [record.key, record])), [memNames]);
  const charKey = flaUrl || rig?.title || "";
  /** Inside the head (or a wrapper of it): the face's parts. */
  const inHeadNow = () => {
    const isHead = (name: string | undefined) => Boolean(name && /^head\b/i.test(name));
    for (let i = stack.length - 1; i > 0; i -= 1) {
      if (isHead(poseNames?.items.get(stack[i].item))) return true;
      if (wrappedOf(rigTimelineOf, stack[i - 1].item) !== stack[i].item) break;
    }
    return false;
  };
  const levelKind = (): NameRecord["kind"] => (symbol === poseItem ? "body" : inHeadNow() ? "head" : "inner");
  /** A part's look: drawn alone into 48 × 48 (to 16 × 16), its shape, and where it is among `all` (the parts of its level). */
  const lookOf = (part: RigPart, all: RigPart[], timeline: Timeline | undefined, at: number, kind: NameRecord["kind"]): PartLook | null => {
    const { x0, y0, x1, y1 } = part.box, bw = x1 - x0, bh = y1 - y0;
    if (!(bw > 0 && bh > 0) || !all.length) return null;
    const side = 48, k = side / Math.max(bw, bh);
    const ctx = new OffscreenCanvas(side, side).getContext("2d", { willReadFrequently: true })! as unknown as CanvasRenderingContext2D;
    drawPartAlone(ctx, part, [k, 0, 0, k, (side - bw * k) / 2 - x0 * k, (side - bh * k) / 2 - y0 * k], timeline, at);
    const bits = bitsFrom(ctx.getImageData(0, 0, side, side).data, side);
    const X0 = Math.min(...all.map((one) => one.box.x0)), X1 = Math.max(...all.map((one) => one.box.x1)), Y0 = Math.min(...all.map((one) => one.box.y0)), Y1 = Math.max(...all.map((one) => one.box.y1));
    const span = Math.max(1, X1 - X0, Y1 - Y0);
    return { bits, ratio: bw / bh, at: [((x0 + x1) / 2 - (X0 + X1) / 2) / span, ((y0 + y1) / 2 - (Y0 + Y1) / 2) / span], size: Math.max(bw, bh) / span, kind };
  };
  const recordOf = (look: PartLook, of: string, place: string, name: string): NameRecord => ({
    key: `${charKey}|${poseItem}|${of}|${place}`, name, shape: encodeBits(look.bits), ratio: look.ratio, at: look.at, size: look.size, kind: look.kind, character: rig?.title || "", time: Date.now(),
  });
  // What has a name in sight (the open level, open branches) is remembered, once a name has settled.
  useEffect(() => {
    if (!rigging || !rig || !charKey) return;
    const timer = window.setTimeout(() => {
      const out: NameRecord[] = [];
      const add = (parts: RigPart[], of: string, timeline: Timeline | undefined, at: number, kind: NameRecord["kind"]) => {
        for (const part of parts) {
          const name = rig.names[of]?.[part.place];
          if (!name || memByKey.get(`${charKey}|${poseItem}|${of}|${part.place}`)?.name === name) continue;
          const look = lookOf(part, parts, timeline, at, kind);
          if (look) out.push(recordOf(look, of, part.place, name));
        }
      };
      add(rigParts, symbol, base, frame, levelKind());
      branches.forEach((one) => add(one.parts, one.symbol, one.timeline, one.frame, "inner"));
      void rememberNames(out);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [rigging, rig?.names, rigParts, branch, mate, memByKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The names offered in a name box (by its tag's key): of parts that look like this one, containing what is typed. */
  const nameSuggestions = (key: string, typed: string): string[] => {
    if (!memNames.length || !rig || !poseNames) return [];
    const inner = innerOf(key), part = inner ? inner.part : rigParts.find((one) => one.place === key);
    if (!part) return [];
    const of = inner ? inner.of.symbol : symbol;
    const look = inner ? lookOf(part, inner.of.parts, inner.of.timeline, inner.of.frame, "inner") : lookOf(part, rigParts, base, frame, levelKind());
    if (!look) return [];
    const own = `${charKey}|${poseItem}|${of}|${part.place}`;
    return namesFor(look, memNames.filter((record) => record.key !== own), { character: rig.title, typed, taken: (name) => poseNames.taken(name, of, part.place) });
  };
  const rigPose = rigging ? working.get(poseItem) ?? doc.symbols.get(poseItem)?.timeline : undefined;
  const rigCount = rigPose ? (stack.length > 1 ? partsAt(rigPose, stack[1].at?.frame ?? 0) : rigParts).length : 0;
  const rigMicro = useMemo(() => (rigging ? microCount(rigTimelineOf, poseItem) : 0), [rigging, working, doc, poseItem]); // eslint-disable-line react-hooks/exhaustive-deps
  const rigLeft = useMemo(() => (rigging && rigNames ? partsLeft(rigTimelineOf, poseItem, rigNames).left : 0), [rigging, working, doc, poseItem, rigNames]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Auto name's last naming, to undo it (gone once a name is typed). */
  const [rigUndo, setRigUndo] = useState<{ names: RigNames; named: number; left: number } | null>(null);
  useEffect(() => { if (!rigging) setRigUndo(null); }, [rigging]);
  /** The blue Auto name button: every part without a name gets one when it can be told what it is (lib/rig autoNamePose). */
  const autoName = () => {
    if (!rig || !poseNames || !base) return;
    setRigAsk([]);
    const levels: Parameters<typeof autoNamePose>[4] = [];
    const isHead = (name: string | undefined) => Boolean(name && /^head\b/i.test(name));
    const inHead = inHeadNow();
    levels.push({ symbol, parts: rigParts.map((part) => ({ place: part.place, box: part.box })), kind: symbol === poseItem ? "body" : inHead ? "head" : null });
    /** The parts of each level, to be looked at (name memory). */
    const seen: Array<{ symbol: string; parts: RigPart[]; timeline: Timeline | undefined; frame: number; kind: NameRecord["kind"] }> = [{ symbol, parts: rigParts, timeline: base, frame, kind: levelKind() }];
    /** Parts without a name that look almost the same as a remembered one (lib/nameMemory closeName): by symbol and place. */
    const remembered = new Map<string, string>();
    const recall = (level: (typeof seen)[number]) => {
      if (!memNames.length) return;
      for (const part of level.parts) {
        if (rig.names[level.symbol]?.[part.place]) continue;
        const look = lookOf(part, level.parts, level.timeline, level.frame, level.kind);
        const own = `${charKey}|${poseItem}|${level.symbol}|${part.place}`;
        const name = look && closeName(look, memNames.filter((record) => record.key !== own), rig.title);
        if (name) remembered.set(`${level.symbol}\n${part.place}`, name);
      }
    };
    recall(seen[0]);
    // At the pose: the face too, once the head is known.
    let names = rig.names;
    if (symbol === poseItem) {
      const first = autoNamePose(rigTimelineOf, poseItem, names, rig.learned || [], levels, remembered);
      const head = rigParts.find((part) => isHead(first.names[symbol]?.[part.place]));
      const layer = head && base.layers[head.layer];
      const into = head && layer ? rigInto(resolveElements(layer, frame)[head.el], layerStateAt(layer, frame)?.offset ?? 0).pop() : undefined;
      if (into) {
        const face = rigPartsOf(into.item, into.timeline, into.frame);
        levels.push({ symbol: into.item, parts: face.map((part) => ({ place: part.place, box: part.box })), kind: "head" });
        seen.push({ symbol: into.item, parts: face, timeline: into.timeline, frame: into.frame, kind: "head" });
        recall(seen[seen.length - 1]);
      }
    }
    const done = autoNamePose(rigTimelineOf, poseItem, names, rig.learned || [], levels, remembered);
    names = done.names;
    if (done.named) { setRigUndo({ names: rig.names, named: done.named, left: done.left }); rig.onNames(names); }
    else setRigUndo(null);
    say(done.named
      ? `Auto name named ${done.named} ${done.named === 1 ? "part" : "parts"}.${done.left ? ` ${done.left} ${done.left === 1 ? "symbol was" : "symbols were"} not recognised: ${done.left === 1 ? "it is" : "they are"} still light grey, please name ${done.left === 1 ? "it" : "them"} yourself.` : ""}`
      : done.left ? `No part could be recognised: ${done.left} ${done.left === 1 ? "symbol is" : "symbols are"} still light grey, please name them yourself.` : "Every part already has a name");
  };
  // ---- Move up (lib/native/fixes): a part taken out of the part holding it, to be a part of its own one level up; saved with the character.
  const [movedNote, setMovedNote] = useState<{ ids: string[]; text: string } | null>(null);
  const [moveAsk, setMoveAsk] = useState<Array<{ symbol: string; place: string; item: string; name: string; from: string }> | null>(null);
  const [moving, setMoving] = useState(false);
  useEffect(() => { if (!rigging) { setMoveAsk(null); } }, [rigging]);
  /** Every symbol that places `item` (the whole library, read now). */
  const parentsOf = (item: string) => {
    const all = new Set<string>([...working.keys()]);
    doc.symbols.forEach((_, name) => all.add(name));
    return [...all].filter((name) => rigTimelineOf(name)?.layers.some((l) => l.frames.some((k) => k.elements.some((el) => el.k === "instance" && el.item === item))));
  };
  /** Whether the pose looks the same at every frame with `fix` (front or behind): drawn small, before and after, and compared. */
  const looksSame = async (fixes: PartFix[]): Promise<boolean> => {
    const pose = rigTimelineOf(poseItem);
    if (!pose) return false;
    const after = new Map(working);
    const timelines = { get: (name: string) => after.get(name) ?? doc.symbols.get(name)?.timeline, set: (name: string, timeline: Timeline) => { after.set(name, timeline); } };
    for (const fix of fixes) applyFix(timelines, fix, fix.parents);
    const use = (map: ReadonlyMap<string, Timeline>) => { renderer.overrides.clear(); for (const [name, timeline] of map) renderer.overrides.set(name, timeline); };
    use(working);
    const rough = inkBox((scratch) => renderer.drawSymbol(scratch as unknown as CanvasRenderingContext2D, poseItem, 0), { x0: -6000, y0: -6000, x1: 6000, y1: 6000 });
    if (!rough) return true;
    const pad = Math.max(rough.w, rough.h) * 0.5, ink = { x: rough.x - pad, y: rough.y - pad, w: rough.w + 2 * pad, h: rough.h + 2 * pad };
    const k = 320 / Math.max(ink.w, ink.h), w = Math.ceil(ink.w * k), h = Math.ceil(ink.h * k);
    const one = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!, two = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
    const draw = (ctx: OffscreenCanvasRenderingContext2D, map: ReadonlyMap<string, Timeline>, f: number) => {
      use(map);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
      ctx.setTransform(k, 0, 0, k, -ink.x * k, -ink.y * k);
      renderer.drawSymbol(ctx as unknown as CanvasRenderingContext2D, poseItem, f);
      return ctx.getImageData(0, 0, w, h).data;
    };
    const frames = pose.length <= 150 ? [...Array(pose.length).keys()] : [...Array(150).keys()].map((i) => Math.round((i * (pose.length - 1)) / 149));
    try {
      for (let n = 0; n < frames.length; n += 1) {
        const a = draw(one, working, frames[n]), b = draw(two, after, frames[n]);
        let off = 0;
        for (let p = 0; p < a.length; p += 4) if (Math.abs(a[p] - b[p]) > 40 || Math.abs(a[p + 1] - b[p + 1]) > 40 || Math.abs(a[p + 2] - b[p + 2]) > 40 || Math.abs(a[p + 3] - b[p + 3]) > 40) off += 1;
        if (off > w * h * 0.0005) return false;
        if (n % 8 === 7) await new Promise((done) => setTimeout(done, 0));
      }
      return true;
    } finally { use(working); }
  };
  /** Moves parts up (each out of the part `symbol` holding it, into the levels above), after checking the pose looks the same. */
  const moveUp = async (list: Array<{ symbol: string; place: string; item: string; name: string; from: string }>) => {
    if (!rig?.onFixes || !flaUrl || moving) { if (!rig?.onFixes) say("Move up works on My characters (with a name code)."); return; }
    setMoving(true);
    try {
      const made: PartFix[] = [], skipped: string[] = [];
      for (const [n, wish] of list.entries()) {
        const why = cannotMoveUp(rigTimelineOf(wish.symbol), wish);
        if (why) { skipped.push(`${wish.name}: ${why}`); continue; }
        const base0 = { id: `m${Date.now().toString(36)}${n}`, kind: "moveUp" as const, symbol: wish.symbol, place: wish.place, item: wish.item, name: wish.name, parents: parentsOf(wish.symbol) };
        say(`Checking every frame of the pose for ${wish.name}…`);
        let chosen: PartFix | null = null;
        for (const where of ["above", "below"] as const) { const fix = { ...base0, where }; if (await looksSame([...made, fix])) { chosen = fix; break; } }
        if (!chosen) { skipped.push(`${wish.name}: other parts of ${wish.from} would cover it differently (in front or behind), so the pose would look different`); continue; }
        made.push(chosen);
      }
      if (!made.length) { say(skipped.length ? `Nothing was moved up. ${skipped.join("; ")}.` : "Nothing to move up."); return; }
      const all = [...fixesOf(doc), ...made];
      const wrong = await rig.onFixes(flaUrl, all);
      if (wrong) { say(`The character could not be changed: ${wrong}`); return; }
      fixDocument(doc as never, all);
      void forgetKeptDoc(flaUrl);
      // This pose's own timelines, in line with the character (one step).
      const next = new Map(working);
      settleFixes(next, all, (name) => doc.symbols.get(name)?.timeline);
      setHist((h) => commitLinked(h, next));
      // The new parts' names (the place of each new layer in the pose level above).
      let names = rig.names;
      for (const fix of made) {
        const parent = stack.find((level, i) => stack[i + 1]?.item === fix.symbol)?.item ?? poseItem;
        const place = `moved:${fix.id}|0|0`;
        if (!namesOfPose(rigTimelineOf, poseItem, names).taken(fix.name, parent, place)) names = withName(names, parent, place, fix.name);
      }
      if (names !== rig.names) rig.onNames(names);
      // Out to where the parts now are.
      const top = Math.min(...made.map((fix) => stack.findIndex((level) => level.item === fix.symbol)).filter((i) => i > 0));
      if (Number.isFinite(top)) setStack((st) => st.slice(0, top));
      const text = `${made.map((fix) => fix.name).join(", ")} moved up out of ${list.find((wish) => wish.name === made[0].name)?.from || "its part"}: ${made.length === 1 ? "it is a part" : "they are parts"} of its own now, for every project${skipped.length ? `. Not moved: ${skipped.join("; ")}` : ""}`;
      setMovedNote({ ids: made.map((fix) => fix.id), text: `${made.map((fix) => fix.name).join(", ")} moved up` });
      say(text);
    } finally { setMoving(false); }
  };
  /** Puts moved-up parts back where they were (the fixes `ids`). */
  const putBack = async (ids: string[]) => {
    if (!rig?.onFixes || !flaUrl) return;
    const keep = fixesOf(doc).filter((fix) => !ids.includes(fix.id));
    const wrong = await rig.onFixes(flaUrl, keep);
    if (wrong) { say(`The character could not be changed: ${wrong}`); return; }
    unfixDocument(doc as never, keep);
    void forgetKeptDoc(flaUrl);
    const keepIds = new Set(keep.map((fix) => fix.id)), next = new Map<string, Timeline>();
    for (const [name, timeline] of working) if (!name.startsWith("Moved up/")) next.set(name, withoutFixes(timeline, keepIds));
    setElIndex(null); setOthers([]);
    setHist((h) => commitLinked(h, next));
    setMovedNote(null);
    say("Put back where it was");
  };
  /** Auto rig: main body parts inside another main part (a neck inside the torso): suggested to be moved up, all with one click. */
  const moveUpSuggestions = () => {
    if (!rig || !poseNames || symbol !== poseItem || !base) return [];
    const MAIN = /^(head|neck|torso|shoulder|wrist|hand|thigh|leg|feet)$/;
    const wordOf = (name: string) => sideless(withoutEnding(name)).toLowerCase();
    const out: Array<{ symbol: string; place: string; item: string; name: string; from: string }> = [];
    const words = new Set(rigParts.map((part) => wordOf(tagName(part))));
    const H = Math.max(...rigParts.map((p) => p.box.y1)) - Math.min(...rigParts.map((p) => p.box.y0));
    for (const part of rigParts) {
      const own = wordOf(tagName(part));
      if (!MAIN.test(own)) continue;
      const layer = base.layers[part.layer];
      const levels = rigInto(resolveElements(layer, frame)[part.el], layerStateAt(layer, frame)?.offset ?? 0);
      const last = levels[levels.length - 1];
      if (!last) continue;
      // By name (no drawing needed); the torso's pieces are drawn for the neck below.
      for (const piece of partsAt(last.timeline, last.frame)) {
        const name = poseNames.part(last.item, piece.place, piece.item);
        const fromFile = rig.names[last.item]?.[piece.place] || nameFromFile(last.timeline.layers[piece.layer]?.fileName ?? last.timeline.layers[piece.layer]?.name ?? "") || nameFromFile(piece.item) || name;
        const word = wordOf(fromFile);
        if (MAIN.test(word) && word !== own && !words.has(word)) out.push({ symbol: last.item, place: piece.place, item: piece.item, name: withoutEnding(fromFile), from: tagName(part) });
      }
      // A neck drawn with the torso (Sardar: shirt, collar, tie and neck in one symbol): the piece at the torso's top that reaches the head.
      if (own === "torso" && !words.has("neck") && !out.some((wish) => wordOf(wish.name) === "neck")) {
        const head = rigParts.find((p) => wordOf(tagName(p)) === "head");
        const toPose = (x: number, y: number) => { let p: [number, number] = [x, y]; for (let i = levels.length - 1; i >= 0; i -= 1) { const m = levels[i].m; p = [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]; } return p; };
        const boxIn = (b: PartBox) => { const c = [toPose(b.x0, b.y0), toPose(b.x1, b.y0), toPose(b.x0, b.y1), toPose(b.x1, b.y1)]; return { x0: Math.min(...c.map((q) => q[0])), y0: Math.min(...c.map((q) => q[1])), x1: Math.max(...c.map((q) => q[0])), y1: Math.max(...c.map((q) => q[1])) }; };
        const T = part.box, mid = (T.x0 + T.x1) / 2;
        const inner = rigPartsOf(last.item, last.timeline, last.frame);
        const tops = inner.map((piece) => ({ piece, b: boxIn(piece.box) }))
          .filter(({ b }) => b.y0 <= T.y0 + H * 0.04 && Math.abs((b.x0 + b.x1) / 2 - mid) < (T.x1 - T.x0) * 0.2 && (!head || b.y0 <= head.box.y1 + H * 0.02))
          .sort((m, n) => m.b.y0 - n.b.y0);
        if (tops.length) out.push({ symbol: last.item, place: tops[0].piece.place, item: tops[0].piece.item, name: "Neck", from: tagName(part) });
      }
    }
    return out;
  };
  const undoAutoName = () => {
    if (!rig || !rigUndo) return;
    rig.onNames(rigUndo.names);
    setRigUndo(null);
    say("Auto name was undone");
  };
  const tagName = (part: { place: string; item: string }, of = symbol) => poseNames?.part(of, part.place, part.item) ?? readable(part.item);
  /** The parts whose tags show: of the open level, or of the open branch. */
  const partsOf = (of: string): RigPart[] => (of === symbol ? rigParts : branches.find((one) => one.symbol === of)?.parts || []);
  /** A part's new name; and its opposite's ("Left Arm": the part on the other side is "Right Arm"). Answers a message when it can't be. */
  function rigName(inSymbol: string, place: string, typed: string): string | null {
    if (!rig || !poseNames) return "The character has no name code yet";
    const name = withoutEnding(typed.replace(/[\\/]+/g, " "));
    if (!name) return "Type a name";
    if (poseNames.taken(name, inSymbol, place)) return `Another part of this pose is already “${withEnding(name, rig.ending)}”`;
    const before = rig.names[inSymbol]?.[place];
    let names = withName(rig.names, inSymbol, place, name);
    const other = oppositeName(name);
    const here = partsOf(inSymbol), index = here.findIndex((part) => part.place === place);
    const after = namesOfPose((item) => working.get(item) ?? doc.symbols.get(item)?.timeline, poseItem, names);
    setRigAsk((list) => list.filter((ask) => !(ask.symbol === inSymbol && ask.place === place)));
    const n = inSymbol === symbol ? -1 : branches.findIndex((one) => one.symbol === inSymbol);
    if (other && n >= 0 && mate) {
      // Inside an arm or a leg: the same symbol inside the other one.
      const twin = sharedInner ? undefined : innerMate(n, here[index]);
      const had = twin && rig.names[twin.of.symbol]?.[twin.part.place];
      if (sharedInner) say("Both sides use the same symbol in the Animate file: the other side shows this name with “copy”");
      else if (!twin) say("No match was found inside the other side: name it yourself");
      else if (had !== other && !after.taken(other, twin.of.symbol, twin.part.place)) {
        if (twin.sure && (!had || (before && had === oppositeName(before)))) {
          names = withName(names, twin.of.symbol, twin.part.place, other);
          say(`The other side is now “${withEnding(other, rig.ending)}”`);
        } else setRigAsk([{ symbol: twin.of.symbol, place: twin.part.place, name: other }]);
      }
    } else if (other && index >= 0) {
      const pair = pairsOf(here.map((part) => part.box)).get(index), partner = pair && here[pair.other];
      if (partner && !after.taken(other, inSymbol, partner.place) && rig.names[inSymbol]?.[partner.place] !== other) {
        const had = rig.names[inSymbol]?.[partner.place];
        if (pair.sure && (!had || (before && had === oppositeName(before)))) {
          names = withName(names, inSymbol, partner.place, other);
          say(`The other side is now “${withEnding(other, rig.ending)}”`);
        } else setRigAsk([{ symbol: inSymbol, place: partner.place, name: other }]);
      } else if (!partner && !here.some((part) => tagName(part, inSymbol) === other)) say("No part was found on the other side: name it yourself");
    }
    rig.onNames(names);
    setRigUndo(null);
    return null;
  }
  /** Step 2: pairs whose names say the same side ("Left Hand" and "Left Hand copy" on the other side): the wrong one, with the question. */
  const rigWrongSides = (again: boolean, of = symbol): typeof rigAsk => {
    if (!rig || !poseNames) return [];
    const here = partsOf(of);
    const sided = here.map((part) => ({ box: part.box, name: tagName(part, of), given: Boolean(rig.names[of]?.[part.place]), copy: /copy/i.test(leafOf(part.item)) }));
    return wrongSides(sided).flatMap(({ index, name }) => {
      const part = here[index], key = `${flaUrl}\n${poseItem}\n${of}\n${part.place}`;
      if ((!again && wrongSideAsked.has(key)) || poseNames.taken(name, of, part.place)) return [];
      wrongSideAsked.add(key);
      return [{ symbol: of, place: part.place, name, question: `The ${of === symbol ? "yellow" : "blue"} part “${withEnding(tagName(part, of), rig.ending)}” is on the other side. Rename it “${withEnding(name, rig.ending)}”?` }];
    });
  };
  // Asked when a level opens in rigging mode.
  useEffect(() => {
    if (!rigging || rigAsk.length || !rigParts.length) return;
    const found = rigWrongSides(false);
    if (found.length) setRigAsk(found);
  }, [rigging, rigParts]); // eslint-disable-line react-hooks/exhaustive-deps
  const answerRig = (yes: boolean) => {
    const ask = rigAsk[0];
    setRigAsk((list) => list.slice(1));
    if (ask && yes && rig && poseNames && !poseNames.taken(ask.name, ask.symbol, ask.place)) rig.onNames(withName(rig.names, ask.symbol, ask.place, ask.name));
  };
  /** The blue button: every part named Left or Right gives its name to the part on the other side. */
  const autoRig = () => {
    if (!rig || !poseNames) return;
    // Parts inside other parts that should be parts of their own (a neck in the torso): asked about together.
    const inside = moveUpSuggestions();
    if (inside.length) setMoveAsk(inside);
    let names = rig.names, count = 0, sided = 0;
    const ask: typeof rigAsk = [];
    // The open level, and the open branch.
    for (const of of branch && !mate ? [symbol, branch.symbol] : [symbol]) {
      const here = partsOf(of), pairs = pairsOf(here.map((part) => part.box));
      const now = new Set(here.map((part) => tagName(part, of).toLowerCase()));
      // Parts on the wrong side first (they are asked about); their pairs are not named from them.
      const wrongs = rigWrongSides(true, of);
      ask.push(...wrongs);
      for (const wrong of wrongs) { const index = here.findIndex((part) => part.place === wrong.place), pair = pairs.get(index); pairs.delete(index); if (pair) pairs.delete(pair.other); }
      here.forEach((part, index) => {
        const other = oppositeName(tagName(part, of)), pair = pairs.get(index), partner = pair && here[pair.other];
        if (!other) return;
        sided += 1;
        if (now.has(other.toLowerCase()) || !partner || oppositeName(tagName(partner, of)) || poseNames.taken(other, of, partner.place)) return;
        now.add(other.toLowerCase());
        if (pair.sure && !rig.names[of]?.[partner.place]) { names = withName(names, of, partner.place, other); count += 1; }
        else ask.push({ symbol: of, place: partner.place, name: other });
      });
    }
    // Two open branches: what has a side in one gives its name to the same symbol inside the other.
    if (mate && !sharedInner) for (const [n, of] of branches.entries()) for (const part of of.parts) {
      const other = oppositeName(tagName(part, of.symbol)), twin = other ? innerMate(n, part) : undefined;
      if (!other) continue;
      sided += 1;
      if (!twin || names[twin.of.symbol]?.[twin.part.place] || tagName(twin.part, twin.of.symbol).toLowerCase() === other.toLowerCase() || poseNames.taken(other, twin.of.symbol, twin.part.place)) continue;
      if (twin.sure) { names = withName(names, twin.of.symbol, twin.part.place, other); count += 1; }
      else ask.push({ symbol: twin.of.symbol, place: twin.part.place, name: other });
    }
    if (count) rig.onNames(names);
    setRigAsk(ask);
    say(count ? `Named ${count} ${count === 1 ? "part" : "parts"} on the other side` : ask.length ? "Please check the marked part" : sided ? "Every left and right part here has its other side named" : "Click a part and name it first, for example “Left Hand”: its right side is then named too");
  };
  /** The number on a tag: its inner symbols open beside it as a branch (again: closed). */
  const toggleBranch = (place: string) => { const open = branches.some((one) => one.part.place === place); closeBranch(); if (!open) setRigBranch(place); };
  useEffect(() => { if (sharedInner) say("Both sides use the same symbol in the Animate file: the other side shows its names with “copy”"); }, [sharedInner, say]);
  /** From a branch into one of its symbols that has symbols of its own. */
  const rigOpenInner = (branch: Branch, part: RigPart) => {
    const layer = branch.timeline.layers[part.layer], element = layer && resolveElements(layer, branch.frame)[part.el];
    if (!layer || !element || element.k !== "instance") return;
    const outer = branch.levels.map((lv, n) => ({ item: lv.item, m: lv.m, at: n === 0 ? { frame, layer: branch.part.layer, el: branch.part.el } : lv.at }));
    const inner = rigInto(element, layerStateAt(layer, branch.frame)?.offset ?? 0).map((lv, n) => ({ item: lv.item, m: lv.m, at: n === 0 ? { frame: branch.frame, layer: part.layer, el: part.el } : lv.at }));
    arriving.current = null;
    setStack((st) => [...st, ...outer, ...inner]);
  };
  /** Into a part: its own parts get the tags. */
  const rigOpen = (part: RigPart) => {
    const layer = base?.layers[part.layer], element = layer && resolveElements(layer, frame)[part.el];
    if (!layer || !element || element.k !== "instance" || !doc.symbols.has(part.item)) return;
    // Through a wrapper too, to the symbol whose parts the badge counted.
    const levels = rigInto(element, layerStateAt(layer, frame)?.offset ?? 0);
    arriving.current = null;
    setStack((st) => [...st, ...levels.map((lv, n) => ({ item: lv.item, m: lv.m, at: n === 0 ? { frame, layer: part.layer, el: part.el } : lv.at }))]);
  };
  /** The names given here, on the timeline's layers (a layer renamed by the user keeps that name). */
  const layerTitles = useMemo(() => {
    const given = rigNames?.[symbol];
    if (!given || !rigEnding || !base) return undefined;
    const out: Record<number, string> = {};
    for (const part of partsAt(base, frame)) if (given[part.place] && base.layers[part.layer].fileName === undefined) out[part.layer] = withEnding(given[part.place], rigEnding);
    return out;
  }, [rigNames, rigEnding, symbol, base, frame]);

  const commitLayers = (layers: Layer[]) => {
    if (!base) return;
    const map = new Map(working);
    map.set(symbol, { ...base, layers, length: lengthOf(layers) });
    setHist((h) => commitLinked(h, map));
  };
  /** The name the player knows a part by (its own, else the one it gives an unnamed one): the panel lights the rows of the parts picked on the stage. */
  const partName = (sel: Sel): string => {
    const layer = shown?.layers[sel.layer], state = layer && layerStateAt(layer, frame);
    const el = state?.key.elements[sel.el];
    if (!layer || !state || !el || (el.k !== "instance" && el.k !== "bitmap")) return "";
    return el.name || autoNameAt(original ? autoNames(original) : undefined, layerKey(shown!.layers, sel.layer), state.key.i, sel.el);
  };
  const pickedNames = selected().map(partName).filter(Boolean);
  /** The part of a layer the value boxes and edits go to: the one picked on the stage when it is on that layer, else the layer's first. */
  const partOn = (layer: number, at: number): number => (elIndex != null && layerIndex === layer ? elIndex : (() => {
    const key = base?.layers[layer] && layerStateAt(base.layers[layer], at)?.key;
    const i = key ? key.elements.findIndex((el) => el.k === "instance" || el.k === "bitmap") : -1;
    return i >= 0 ? i : 0;
  })());
  const keyValues = (() => {
    if (!keyPick || !base?.layers[keyPick.layer]) return null;
    const el = layerStateAt(base.layers[keyPick.layer], keyPick.frame)?.key.elements[partOn(keyPick.layer, keyPick.frame)];
    return { layer: keyPick.layer, frame: keyPick.frame, values: el ? (createjsValuesOf(el) as unknown as Record<string, number>) : null };
  })();
  /** The panel's keyframes of a layer after a drag or an add (as "anchors": where each keyframe was → where it is now) applied natively. */
  const keysApplied = (index: number, anchors: Anchor[]): Layer | null => {
    const layer = base?.layers[index], fla = panelSymbol?.layers[index];
    if (!layer || !fla) return null;
    const now = fileAnchors(fla);
    let out = layer;
    if (anchors.length === now.length + 1) {
      const added = anchors.find((a) => !now.some((b) => b[0] === a[0]));
      if (added) out = insertKeyframe(out, Math.round(added[1]));
    } else if (anchors.length === now.length) {
      anchors.forEach((a, k) => { if (k < anchors.length - 1 && a[1] !== now[k][1]) out = moveKeyframe(out, now[k][0], Math.round(a[1])); });
    }
    return out === layer ? null : out;
  };
  /** One frame operation of the panel on the frames selected in it (layers, from … to). One undo step. */
  const runPanelOp = (op: FrameOp, sel: { layers: number[]; from: number; to: number; whole?: boolean }, by = 0) => {
    if (!base) return;
    // F5 / ⇧F5 with no frames selected: every layer, locked and hidden ones too, so they stay in time. One that ended before the
    // playhead is left as it is.
    if (sel.whole && (op === "insert-frame" || op === "remove-frames")) {
      const endOf = (l: Layer) => l.frames.reduce((most, k) => Math.max(most, k.i + k.d), 0);
      const last = base.layers.reduce((most, l) => Math.max(most, endOf(l)), 0), at = sel.from;
      if (op === "remove-frames" && (at >= last || last <= 1)) { say("There is no frame to remove here."); return; }
      commitLayers(base.layers.map((l) => {
        if (l.type === "folder" || !l.frames.length) return l;
        if (endOf(l) <= at) return op === "insert-frame" && at >= last && endOf(l) === last ? insertFrames(l, at, 1) : l;
        return op === "insert-frame" ? insertFrames(l, at, 1) : removeFrames(l, at, at);
      }));
      if (op === "remove-frames") setFrame((f) => Math.max(0, Math.min(f, last - 2)));
      return;
    }
    const clip = frameClipboard;
    if (op === "paste-place") {
      if (!clip || clip.symbol !== symbol) { say("Nothing to paste in place: copy keyframes first (⌘C)."); return; }
      sel = { layers: [clip.layer], from: clip.from, to: clip.from };
      op = "paste";
    }
    const ids = sel.layers.filter((i) => base.layers[i] && base.layers[i].type !== "folder" && !base.layers[i].locked);
    if (!ids.length) { say("These layers can't be changed here (locked layers and folders)."); return; }
    const count = sel.to - sel.from + 1;
    const per = (change: (l: Layer) => Layer): boolean => {
      let changed = false;
      const layers = base.layers.map((l, i) => { if (!ids.includes(i)) return l; const next = change(l); if (next !== l) changed = true; return next; });
      if (changed) commitLayers(layers);
      return changed;
    };
    const startsTouched = (l: Layer) => [...new Set(Array.from({ length: count }, (_, n) => layerStateAt(l, sel.from + n)?.key.i).filter((i): i is number => i != null))];
    switch (op) {
      case "insert-frame": per((l) => insertFrames(l, sel.from, count)); return;
      case "remove-frames": if (!per((l) => removeFrames(l, sel.from, sel.to))) say("The first frame of a layer can't be removed."); else setFrame((f) => Math.min(f, sel.from)); return;
      case "insert-keyframe": per((l) => { let out = l; for (let f = sel.from; f <= sel.to; f += 1) if (!out.frames.some((k) => k.i === f)) out = insertKeyframe(out, f); return out; }); return;
      case "blank-keyframe": if (!per((l) => insertBlankKeyframe(l, sel.from))) say("There is no frame to put a blank keyframe on there."); return;
      case "clear-keyframe": per((l) => { let out = l; for (const k of l.frames) if (k.i > 0 && k.i >= sel.from && k.i <= sel.to) out = clearKeyframe(out, k.i); return out; }); return;
      case "delete-drawing": if (!per((l) => blankKeyframes(l, sel.from, sel.to))) say("Select a keyframe to delete its drawing (it becomes a blank keyframe)."); return;
      case "create-tween": case "create-shape-tween": case "remove-tween": {
        let made = 0;
        const done = per((l) => {
          let out = l;
          for (const i of startsTouched(l)) {
            const k = out.frames.find((x) => x.i === i);
            if (!k) continue;
            const wants = op === "create-tween" ? k.tween !== "motion" && k.elements.some((el) => el.k === "instance")
              : op === "create-shape-tween" ? k.tween !== "shape" && k.elements.some((el) => el.k === "shape") : false;
            // No keyframe where the span ends: one is made on its last frame, holding the same drawing or parts, so the tween is there
            // at once and the end is changed by editing that keyframe (or the playhead moved into the tween and the drawing changed there).
            if (wants && !out.frames.some((x) => x.i === k.i + k.d) && k.d > 1) { out = insertKeyframe(out, k.i + k.d - 1); made += 1; }
            const key = out.frames.find((x) => x.i === i)!, next = out.frames.find((x) => x.i === key.i + key.d);
            if (op === "create-tween" && wants && next) out = setTween(out, i, "motion");
            if (op === "create-shape-tween" && wants && next && next.elements.some((el) => el.k === "shape")) out = setTween(out, i, "shape");
            if (op === "remove-tween" && key.tween) out = setTween(out, i, null);
          }
          return out;
        });
        if (!done) say(op === "create-shape-tween" ? "A shape tween needs a drawn shape (not a symbol) on the keyframe, and at least two frames: add frames first (F5). For a symbol use Create Classic Tween."
          : op === "create-tween" ? "A classic tween needs a symbol or picture on the keyframe, and at least two frames: add frames first (F5). For a drawn shape use Create Shape Tween." : "No tween in these frames.");
        else if (made) say(`Tween made, with a keyframe added where it ends: change the drawing on ${made === 1 ? "that keyframe" : "those keyframes"} to animate it.`);
        return;
      }
      case "copy": case "cut": {
        frameClipboard = { clips: ids.map((i) => ({ offset: i - ids[0], clip: copyFrames(base.layers[i], sel.from, sel.to) })), from: sel.from, layer: ids[0], symbol };
        setHasFrames(true);
        if (op === "cut") per((l) => cutFrames(l, sel.from, sel.to).layer);
        return;
      }
      case "paste": {
        if (!clip) { say("Nothing to paste: copy frames first."); return; }
        const layers = base.layers.slice();
        let skipped = 0;
        for (const { offset, clip: c } of clip.clips) {
          const i = sel.layers[0] + offset, layer = layers[i];
          if (!layer || layer.type === "folder" || layer.locked || (holdsSound(layer) && clipHasArt(c))) { skipped += 1; continue; }
          layers[i] = pasteFrames(layer, sel.from, c);
        }
        commitLayers(layers);
        if (skipped) say(`${skipped} layer${skipped > 1 ? "s" : ""} of the copy had nowhere to go (locked, a folder, an audio layer, or past the last layer).`);
        return;
      }
      case "move": if (!per((l) => moveFrames(l, sel.from, sel.to, by))) say("No keyframes moved: select frames that hold keyframes (the first keyframe of a layer can only move later)."); return;
      case "reverse": if (!per((l) => reverseFrames(l, sel.from, sel.to))) say("Select frames that hold at least two keyframes, then choose Reverse Frames."); return;
      case "synchronize": say(per((l) => synchronizeSymbols(l, sel.from, sel.to)) ? "Symbols synchronized: their animation plays on across these keyframes (⌘Z undoes it)" : "Nothing to synchronize: the symbols on these keyframes play on already, or hold a single frame."); return;
    }
  };
  const fileEaseAt = (layer: number, at: number) => {
    const fileLayer = original?.layers.find((_, i) => base && layerKey(original.layers, i) === layerKey(base.layers, layer));
    return fileLayer?.frames.find((k) => k.i === at)?.ease;
  };
  const setPanelEase = (layer: number, at: number, value: number | null) => edit((l) => setEase(l, at, value == null ? (fileEaseAt(layer, at) ?? {}) : easeOfNumber(value)), layer);
  const panelEl = embedded && panelSymbol ? (
    <PoseTimeline
      key={`${stack.length}:${symbol}`}
      crumbs={[...(crumbs || []), ...stack.map((l, i) => (i === 0 ? (poses.find((p) => p.item === l.item)?.name || readable(l.item)) : titleOf(l.item)))]}
      layerTitles={layerTitles}
      symbol={{ ...panelSymbol, frames: playLength }}
      frame={frame}
      playing={playing}
      // Like a character's older edits: no arrangement edit while the layers are as the file has them (the panel then offers no "reset layers").
      layerEdit={base && !asTheFileHasThem(base, original) ? arrangementOf(base) : undefined}
      onLayerEdit={(change) => {
        if (!base || !panelSymbol) return;
        const next = change(arrangementOf(base));
        const layers = next ? arrangeNative(base, panelSymbol.layers, next) : fileArrangement(base, original ?? base);
        commitLayers(layers);
        if (layers.length !== base.layers.length) { setElIndex(null); setOthers([]); setLayerIndex(0); }
      }}
      onDuplicateLayers={(ids) => {
        if (!base) return;
        const made = duplicateLayers(base.layers, ids);
        if (!made.copies.length) { say("Folders and mask layers are not duplicated: pick a plain layer"); return; }
        commitLayers(made.layers);
        setLayerIndex(made.copies[0]); setElIndex(null); setOthers([]);
      }}
      onListLibrary={async () => libraryNames}
      onAddSymbol={(name, above) => addSymbolLayer(name, above ?? 0)}
      onAddPicture={(item, above) => void addPictureLayer({ url: item.url, name: item.name }, above ?? 0)}
      onUploadPicture={(file, above) => void addPictureLayer({ file, name: file.name }, above ?? 0)}
      onNotice={say}
      onEmptyPress={() => { setElIndex(null); setOthers([]); setDirectIds([]); }}
      editable={base ? Object.fromEntries(base.layers.map((l, i) => [i, l.type !== "folder"])) : undefined}
      keyValues={keyValues}
      pickedProp={pickedNames[0] ?? null}
      pickedProps={pickedNames}
      pickedLayers={[...new Set(selected().map((sel) => sel.layer))]}
      onPickLayers={(ids) => {
        const picks = ids.flatMap((i) => { const key = shown?.layers[i] && layerStateAt(shown.layers[i], frame)?.key; return key?.elements.length ? [{ layer: i, el: 0 }] : []; });
        if (!picks.length) return;
        setLayerIndex(picks[0].layer); setElIndex(picks[0].el); setOthers(picks.slice(1));
      }}
      onFrameOp={runPanelOp}
      shapeTweens
      canPaste={hasFrames}
      onSelectLayer={(index) => {
        focusRef.current = "timeline";
        if (index == null) { setElIndex(null); setOthers([]); return; }
        const key = shown?.layers[index] && layerStateAt(shown.layers[index], frame)?.key;
        setLayerIndex(index); setElIndex(key?.elements.length ? 0 : null); setOthers([]);
      }}
      onSelectKey={(layer, at) => setKeyPick(at == null ? null : { layer, frame: at })}
      onSetValue={(layer, at, patch) => {
        const el = partOn(layer, at);
        if (!patch) {
          // Back to the file's values: the same part of the file's own keyframe there.
          const fileLayer = original?.layers.find((_, i) => base && layerKey(original.layers, i) === layerKey(base.layers, layer));
          const fileEl = fileLayer && layerStateAt(fileLayer, at)?.key.elements[el];
          if (fileEl) edit((l) => setElement(l, at, el, (x) => ({ ...x, m: fileEl.m, ...(fileEl.k === "instance" && x.k === "instance" ? { pivot: fileEl.pivot, alpha: fileEl.alpha } : {}) }) as FlaElement), layer);
          return;
        }
        edit((l) => setElement(l, at, el, (x) => withCreatejsValues(x, patch)), layer);
      }}
      // The playhead may stand on the empty frames past the pose's end, as on the scene (Animate shows nothing there).
      onSeek={(f) => { setPlaying(false); setFrame(Math.max(0, Math.min(playLength - 1, Math.round(f)))); }}
      onPlay={() => setPlaying((p) => !p)}
      onCrumb={(index) => {
        const outer = (crumbs || []).length;
        if (index < outer) { onStepOut?.(); return; }
        setStack((st) => st.slice(0, index - outer + 1));
      }}
      onStepInto={(layerIndex2, at, js) => {
        const key = shown?.layers[layerIndex2] && layerStateAt(shown.layers[layerIndex2], at)?.key;
        const part = key?.elements.find((el) => el.k === "instance" && renderer.classOfItem(el.item) === js);
        if (!part || part.k !== "instance" || !doc.symbols.has(part.item)) { say("Nothing to step into here: this is plain artwork"); return; }
        if (libraryStateOf(working).locked?.includes(part.item)) { say(`${readable(part.item.slice(part.item.lastIndexOf("/") + 1))} is locked in the Library: unlock it to edit it`); return; }
        arriving.current = null;
        setStack((st) => [...st, { item: part.item, m: [...part.m] as Matrix, at: { frame: at, layer: layerIndex2, el: key!.elements.indexOf(part) } }]);
      }}
      onSetEase={(layer, key: FlaFrame, value) => setPanelEase(layer, key.i, value)}
      onPreviewEase={(layer, key: FlaFrame, value) => setEasePreview(value == null ? null : { layer, at: key.i, value })}
      onSetTweenEase={(layer, at, value) => setPanelEase(layer, at, value)}
      onPreviewTweenEase={(layer, at, value) => setEasePreview(value == null ? null : { layer, at, value })}
      onSetKeys={(index, anchors) => { setPanelPreview(null); const next = anchors && keysApplied(index, anchors); if (next) edit(() => next, index); }}
      onPreviewKeys={(index, anchors) => { const next = anchors && keysApplied(index, anchors); setPanelPreview(next ? new Map([[index, next]]) : null); }}
      onCopyKey={(fromLayer, fromAt, toLayer, toAt) => {
        if (!base) return;
        const target = base.layers[toLayer], key = base.layers[fromLayer]?.frames.find((k) => k.i === fromAt);
        if (!key) return;
        if (!target || target.type === "folder" || target.locked) { say("That layer can't take the keyframe (locked or a folder)"); return; }
        const copied = copyFrames(base.layers[fromLayer], key.i, key.i + key.d - 1);
        if (holdsSound(target) && clipHasArt(copied)) { say(`${SOUND_ONLY}: the keyframe's drawing can't go there`); return; }
        edit((l) => pasteFrames(l, toAt, copied), toLayer);
      }}
    />
  ) : null;
  // ---- In place: the part menu's actions (and their shortcuts), on the parts picked on the stage, as the older pose view had them.
  const pickedLayers = (): number[] => [...new Set(selected().map((o) => o.layer))];
  /** A change of the layer arrangement made by the older pose view's own helpers (arrange, group), applied natively; the picked parts stay picked. */
  const arrangeWith = (make: (fla: NonNullable<typeof panelSymbol>["layers"], current: SymbolLayerEdit) => SymbolLayerEdit | null, nothing: string) => {
    if (!base || !panelSymbol) return;
    const next = make(panelSymbol.layers, arrangementOf(base));
    if (!next) { say(nothing); return; }
    const moved = arrangedPositions(panelSymbol.layers, next);
    commitLayers(arrangeNative(base, panelSymbol.layers, next));
    const sel = selected().flatMap((o) => (moved.has(o.layer) ? [{ layer: moved.get(o.layer)!, el: o.el }] : []));
    if (sel.length) { setLayerIndex(sel[0].layer); setElIndex(sel[0].el); setOthers(sel.slice(1)); }
  };
  /** Flip the picked parts about their transformation point (several: about the middle of their box), on this frame. */
  const flipSelected = (axis: "h" | "v") => {
    if (!base || !handleModel) { say("Pick a part first to flip it."); return; }
    const [cx, cy] = handleModel.pivot, sx = axis === "h" ? -1 : 1, sy = axis === "v" ? -1 : 1;
    const flip: Matrix = [sx, 0, 0, sy, cx - sx * cx, cy - sy * cy];
    let layers = base.layers.slice();
    for (const p of handleModel.parts) layers[p.layer] = setMatrix(layers[p.layer], frame, p.el, mulM(flip, p.part.m));
    commitLayers(layers);
    layers = [];
  };
  /** The picked parts when they are all on one layer that holds other parts here too: Illustrator then arranges and groups inside it. */
  const inOneKeyframe = (): { layer: number; els: number[]; count: number } | null => {
    if (!base) return null;
    const sel = selected();
    if (!sel.length || new Set(sel.map((o) => o.layer)).size !== 1) return null;
    const layer = base.layers[sel[0].layer];
    if (!layer || layer.locked) return null;
    return { layer: sel[0].layer, els: sel.map((o) => o.el), count: resolveElements(layer, frame).length };
  };
  const arrangeInKeyframe = (mode: "toFront" | "toBack" | "forward" | "backward"): boolean => {
    const here = inOneKeyframe();
    if (!base || !here || here.count <= here.els.length) return false;
    const picked = new Set(here.els);
    let order = Array.from({ length: here.count }, (_, i) => i);
    if (mode === "toFront" || mode === "toBack") { const moving = order.filter((i) => picked.has(i)), rest = order.filter((i) => !picked.has(i)); order = mode === "toFront" ? [...rest, ...moving] : [...moving, ...rest]; }
    else if (mode === "forward") { for (let i = order.length - 2; i >= 0; i -= 1) if (picked.has(order[i]) && !picked.has(order[i + 1])) [order[i], order[i + 1]] = [order[i + 1], order[i]]; }
    else { for (let i = 1; i < order.length; i += 1) if (picked.has(order[i]) && !picked.has(order[i - 1])) [order[i], order[i - 1]] = [order[i - 1], order[i]]; }
    commitLayers(base.layers.map((l, i) => (i === here.layer ? setKeyElements(l, frame, (els) => order.map((o) => els[o]).filter(Boolean)) : l)));
    const now = here.els.map((el) => order.indexOf(el));
    setLayerIndex(here.layer); setElIndex(now[0]); setOthers(now.slice(1).map((el) => ({ layer: here.layer, el })));
    return true;
  };
  const groupInKeyframe = (ungroup: boolean): boolean => {
    const here = inOneKeyframe();
    if (!base || !here) return false;
    const els = resolveElements(base.layers[here.layer], frame);
    const groups = new Set(here.els.map((i) => els[i]?.group).filter((g): g is string => Boolean(g)));
    if (ungroup) {
      if (!groups.size) return false;
      commitLayers(base.layers.map((l, i) => (i === here.layer ? setKeyElements(l, frame, (list) => list.map((el) => (el.group && groups.has(el.group) ? (({ group: _g, ...rest }) => rest)(el) as FlaElement : el))) : l)));
      say("Ungrouped.");
      return true;
    }
    if (here.els.length < 2) return false;
    const id = `g${Date.now().toString(36)}`, picked = new Set(here.els);
    commitLayers(base.layers.map((l, i) => (i === here.layer ? setKeyElements(l, frame, (list) => list.map((el, ei) => (picked.has(ei) ? { ...el, group: id } : el))) : l)));
    say(`Grouped ${here.els.length} parts on this layer — a click picks the group; Open Select (A) reaches its shapes.`);
    return true;
  };
  const timelineNow = (item: string) => working.get(item) ?? doc.symbols.get(item)?.timeline;
  /** F8: the picked parts and drawings become a new symbol of this character, inside the level that is open. */
  const makeSymbol = (name: string) => {
    if (!base) return;
    const picks = selected().filter((o) => base.layers[o.layer] && !base.layers[o.layer].locked);
    // Its registration point: the middle of what is picked.
    const corners = picks.flatMap((o) => {
      const el = resolveElements(base.layers[o.layer], frame)[o.el], box = el && localBoxOf(base.layers[o.layer], o);
      return el && box ? ([[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]] as Pt[]).map((p) => applyM(el.m, p)) : [];
    });
    if (!corners.length) { say("Pick a part or drawing first, then press F8."); return; }
    const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
    const item = newLibraryItem(doc, working, name);
    const made = convertToSymbol(base.layers, picks, frame, item.name, [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], timelineNow);
    if (!made) return;
    const map = new Map(item.working);
    map.set(item.name, made.symbol);
    map.set(symbol, { ...base, layers: made.layers, length: lengthOf(made.layers) });
    setHist((h) => commitLinked(h, map));
    setLayerIndex(made.picked.layer); setElIndex(made.picked.el); setOthers([]);
    say(`“${readable(leafOf(item.name))}” is a symbol now: double-click it to work inside.`);
  };
  /** ⇧⌘B: the picked symbols are opened into what they hold; on a group of drawings it ungroups (Animate's Break Apart). */
  const breakPicked = () => {
    if (!base) return;
    const picks = selected().filter((o) => base.layers[o.layer] && !base.layers[o.layer].locked);
    const out = breakApart(base.layers, picks, frame, timelineNow, Date.now().toString(36));
    if (!out.broken) {
      if (out.masked.length) say("This symbol has a mask inside, so it can't be broken apart: double-click it to work inside.");
      else if (!groupInKeyframe(true)) say("Pick a symbol or a group to break apart.");
      return;
    }
    commitLayers(out.layers);
    // What was on the same layers and not broken apart is let go: the pieces that came out are what is picked.
    setLayerIndex(out.picked[0]?.layer ?? layerIndex); setElIndex(out.picked[0]?.el ?? null); setOthers(out.picked.slice(1));
    say(`Broken apart into ${out.picked.length} piece${out.picked.length === 1 ? "" : "s"}${out.seeThrough ? " (its see-through setting is not kept on the drawings)" : ""}.`);
  };
  const partAction = (action: PartAction) => {
    setPartMenu(null);
    const ids = pickedLayers();
    const needPart = (what: string) => { if (ids.length) return true; say(`Pick a part first to ${what}.`); return false; };
    switch (action) {
      case "symbol": {
        if (!needPart("make a symbol of it")) return;
        let n = 1;
        while (doc.symbols.has(`Symbol ${n}`)) n += 1;
        setSymbolName(`Symbol ${n}`);
        return;
      }
      case "breakApart": if (needPart("break it apart")) breakPicked(); return;
      case "cut": if (needPart("cut it")) { copyPart(); deleteSelected(); } return;
      case "copy": copyPart(); return;
      case "paste": void pastePart("above"); return;
      case "pasteFront": void pastePart("front"); return;
      case "pasteBack": void pastePart("back"); return;
      case "swap": void swapPart(); return;
      case "rig": rig?.onStart(); return;
      case "moveUp": {
        const p = pickedPart();
        if (!p || p.fix || p.el.k !== "instance") { say("Pick one part (a symbol) inside a part first."); return; }
        const name = withoutEnding(poseNames?.part(symbol, p.place, p.el.item) ?? readable(p.el.item));
        void moveUp([{ symbol, place: p.place, item: p.el.item, name, from: titleOf(symbol) }]);
        return;
      }
      case "putBack": { const p = pickedPart(); if (p?.fix) void putBack([p.fix.id]); return; }
      case "toFront": case "forward": case "backward": case "toBack":
        if (arrangeInKeyframe(action)) return;
        if (needPart("arrange it")) arrangeWith((fla, current) => arrangeSymbolLayers(fla, current, ids, action === "toFront" ? "front" : action === "toBack" ? "back" : action), "It can't go further that way.");
        return;
      case "duplicate": if (needPart("duplicate its layer")) duplicateSelected(); return;
      case "flipH": case "flipV": flipSelected(action === "flipH" ? "h" : "v"); return;
      case "pivot": if (handleModel?.single) resetPivot(); else say("Pick one part (a symbol) to reset its registration point."); return;
      case "group": if (groupInKeyframe(false)) return; if (needPart("group it")) arrangeWith((fla, current) => groupLayers(fla, current, ids), "These layers can't go in a folder together."); return;
      case "ungroup": {
        if (groupInKeyframe(true)) return;
        if (!needPart("ungroup it") || !base) return;
        const folder = base.layers[ids[0]]?.parent;
        if (folder == null || base.layers[folder]?.type !== "folder") { say("This layer is not in a folder."); return; }
        arrangeWith((fla, current) => ungroupLayer(fla, current, folder), "Nothing to ungroup.");
        return;
      }
      case "hide": case "lock":
        if (!needPart(action === "hide" ? "hide its layer" : "lock its layer") || !base) return;
        commitLayers(base.layers.map((l, i) => (ids.includes(i) ? (action === "hide" ? setLayerOff(l, true) : setLayerLocked(l, true)) : l)));
        setElIndex(null); setOthers([]);
        return;
      case "delete": if (needPart("delete its layer")) deleteSelected(); return;
      case "back": if (stack.length > 1) setStack((st) => st.slice(0, -1)); else onStepOut?.(); return;
    }
  };
  /** The picked part, when it is one symbol: for Move up / Put back (lib/native/fixes). */
  const pickedPart = () => {
    if (!base || elIndex == null || others.length) return null;
    const layer = base.layers[layerIndex], el = layer && resolveElements(layer, frame)[elIndex];
    if (!layer || !el || el.k !== "instance") return null;
    const fix = layer.moved ? fixesOf(doc).find((f) => f.id === layer.moved) : undefined;
    return { layer, el, place: placeKey(base.layers, layerIndex, elIndex), fix };
  };
  const moveUpFrom = (() => { const p = rig?.onFixes && rig.ending && stack.length > 1 ? pickedPart() : null; return p && !p.fix ? titleOf(symbol) : undefined; })();
  const putBackInto = (() => { const p = rig?.onFixes ? pickedPart() : null; return p?.fix ? titleOf(p.fix.symbol) : undefined; })();
  const partActionRef = useRef(partAction);
  partActionRef.current = partAction;
  // In place, Esc steps out one level at a time (as a double-click on empty stage, and as the older pose view did): out of the part
  // stepped into first; at the pose's own level the scene's Esc takes it back to the scene. Registered while inside a part, after the
  // scene's own, so it closes first (lib/escClose).
  useEscClose(Boolean(embedded) && stack.length > 1, () => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)));
  useEscClose(Boolean(partMenu), () => setPartMenu(null));
  useEffect(() => {
    if (!partMenu) return;
    const close = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest?.(".cb-symbol-menu")) setPartMenu(null); };
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [partMenu]);

  // Messages from outside (older edits converted…) go to the scene's notice once.
  // Pictures dropped from the computer: stored first, then added to the timelines as they are by then (they may have changed meanwhile).
  const dropNow = useRef<{ symbol: string; add: typeof addLayersWith } | null>(null);
  useEffect(() => { dropNow.current = { symbol, add: addLayersWith }; });
  useEffect(() => () => { dropNow.current = null; }, []);
  /** A new layer for each picture, its middle where it was let go, as big as it would be on the scene's canvas. One undo step. */
  const dropPictures = async (dropped: File[], clientX: number, clientY: number) => {
    const spot = levelPoint(clientX, clientY), right = levelPoint(clientX + 1, clientY), down = levelPoint(clientX, clientY + 1);
    if (!spot || !right || !down) return;
    const perPixel = Math.sqrt(Math.abs((right[0] - spot[0]) * (down[1] - spot[1]) - (right[1] - spot[1]) * (down[0] - spot[0])));
    const area = shownAreaRef.current(), into = symbol, step = DROP_STEP * (pictureSize?.(1, 1) ?? 1);
    const files = acceptPictures ? await acceptPictures(dropped) : dropped.filter((file) => file.type.startsWith("image/"));
    const items: { el: FlaElement; name: string }[] = [], failed: string[] = [];
    for (const original of files) {
      try {
        const { file, density } = await pixelPicture(original);
        const name = original.name.replace(/\.[a-z0-9]+$/i, "") || "Picture";
        const added = await addPicture({ doc, renderer }, { ...(uploadPicture ? { url: await uploadPicture(file) } : { bytes: new Uint8Array(await file.arrayBuffer()) }), name });
        const w = added.width / density, h = added.height / density, size = pictureSize?.(w, h);
        const k = (size ? size * perPixel : Math.min(1, (area.w * 0.4) / w, (area.h * 0.4) / h)) / density;
        // Each next one a little further down and to the right.
        const x = spot[0] + (right[0] - spot[0] + down[0] - spot[0]) * step * items.length, y = spot[1] + (right[1] - spot[1] + down[1] - spot[1]) * step * items.length;
        items.push({ el: { k: "bitmap", item: added.item, m: [k, 0, 0, k, x - (added.width * k) / 2, y - (added.height * k) / 2] }, name });
      } catch (error) { failed.push(`“${original.name}” could not be added${error instanceof Error && error.message ? `: ${error.message}` : ""}`); }
    }
    if (failed.length) say(failed.length === 1 ? failed[0] : `${failed.length} pictures could not be added`);
    if (!items.length) return;
    if (dropNow.current?.symbol !== into) { onNotice?.("You left that part of the pose before the picture was ready — drop it again."); return; }
    dropNow.current.add(items);
    onPointTool?.(false); // the Selection tool
  };
  const toldOutside = useRef("");
  useEffect(() => { if (embedded && outsideNote && toldOutside.current !== outsideNote) { toldOutside.current = outsideNote; onNotice?.(outsideNote); } }, [embedded, outsideNote, onNotice]);

  // The stage with the tags of rigging mode.
  const rigEl = rigging && rig && base && (() => {
    const v = viewOf(canvasW, canvasH), k = stageCss.w / canvasW;
    const css = (x: number, y: number) => onCanvas(v, [x, y]).map((n) => n * k) as [number, number];
    const named = playing ? [] : rigParts;
    const corners = named.flatMap(({ box }) => [css(box.x0, box.y0), css(box.x1, box.y0), css(box.x0, box.y1), css(box.x1, box.y1)]);
    const pose = corners.length ? { x0: Math.min(...corners.map((c) => c[0])), x1: Math.max(...corners.map((c) => c[0])) } : { x0: 0, x1: stageCss.w };
    const tagsOf = (parts: RigPart[], of: string, m: Matrix | null, head: string, copy = false): RigTag[] => parts.map((part) => {
      const at = m ? applyM(m, [part.x, part.y]) : [part.x, part.y];
      const [x, y] = css(at[0], at[1]), name = copy ? `${tagName(part, of)} copy` : tagName(part, of);
      return { key: head + part.place, name: withEnding(name, rig.ending), base: name, inside: part.inside, x, y,
        box: [part.box.x0, part.box.y0, part.box.x1, part.box.y1].map(Math.round).join(","), named: Boolean(rig.names[of]?.[part.place]), innerNamed: Boolean(part.inner && Object.keys(rig.names[part.inner] || {}).length) };
    });
    const tags = tagsOf(named, symbol, null, "");
    const open = playing ? [] : branches.map((of, n) => ({ key: of.part.place, tags: tagsOf(of.parts, of.symbol, of.m, innerKey(n, ""), n === copyBranch) }));
    const asked = rigAsk[0], askedKey = asked && (asked.symbol === symbol ? asked.place : innerKey(Math.max(0, branches.findIndex((one) => one.symbol === asked.symbol)), asked.place));
    const lit = askedKey ?? rigPick ?? rigOver;
    const litIn = open.length ? innerOf(lit) : null, litMate = litIn && lit !== askedKey ? innerMate(litIn.n, litIn.part) : undefined;
    const litPart = litIn ? litIn.part : named.find((part) => part.place === lit);
    return (
      <RigOverlay width={stageCss.w} height={stageCss.h} pose={pose} tags={tags}
        title={`${rig.title} (${rigCount} ${rigCount === 1 ? "Symbol" : "Symbols"})${rigMicro ? ` + ${rigMicro} micro ${rigMicro === 1 ? "symbol" : "symbols"}` : ""}`} level={stack.length > 1 ? titleOf(symbol) : undefined}
        selected={rigPick} onSelect={setRigPick} onHover={setRigOver}
        asking={asked && !moveAsk ? { key: askedKey, name: asked.name, question: asked.question, blue: asked.symbol !== symbol, onAnswer: answerRig } : null}
        branches={open} matched={litMate ? innerKey(litMate.n, litMate.part.place) : null} suggestNames={nameSuggestions}
        onRename={(key, name) => { const inner = innerOf(key); return inner ? rigName(inner.of.symbol, inner.part.place, inner.n === copyBranch ? withoutCopy(name) : name) : key.startsWith(IN) ? null : rigName(symbol, key, name); }}
        onBranch={toggleBranch}
        onOpen={(key) => {
          if (key.startsWith(IN)) { const inner = innerOf(key); if (inner) rigOpenInner(inner.of, inner.part); return; }
          const part = rigParts.find((item) => item.place === key); if (part) rigOpen(part);
        }}
        walk={rig.walk ? { ...rig.walk, left: rigLeft } : null} scan={rig.scan}
        onAuto={autoRig} onAutoName={autoName} onTitle={rig.onTitle} onExit={() => { setStack((st) => (st.length > 1 ? st.slice(0, 1) : st)); rig.onExit(); }}
        autoNamed={rigUndo && !asked ? { named: rigUndo.named, left: rigUndo.left, onUndo: undoAutoName } : null}
        moveAsk={moveAsk ? { list: moveAsk, busy: moving, onAnswer: (yes) => { const list = moveAsk; if (!yes) { setMoveAsk(null); return; } void moveUp(list).finally(() => setMoveAsk(null)); } } : null}
        moved={movedNote && !moveAsk ? { text: movedNote.text, onPutBack: () => void putBack(movedNote.ids) } : null}
        outlineKey={`${litIn ? `${litIn.n}:${litIn.of.part.place}>${litMate?.part.place}>` : ""}${litPart?.place || ""}|${frame}|${v.m.map((n) => n.toFixed(2)).join()}|${canvasW}x${canvasH}`}
        outline={(target) => {
          if (target.width !== canvasW) target.width = canvasW;
          if (target.height !== canvasH) target.height = canvasH;
          const ctx = target.getContext("2d")!;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalCompositeOperation = "source-over";
          ctx.clearRect(0, 0, canvasW, canvasH);
          if (!litPart) return;
          // Each part alone, spread by the line's width, in yellow (a symbol of a branch: in blue, and thinner its match on the other side);
          // then the part itself cut out of it.
          const outlined = (draw: (g: CanvasRenderingContext2D) => void, colour: string, line: number) => {
            const alone = new OffscreenCanvas(canvasW, canvasH), g = alone.getContext("2d")! as unknown as CanvasRenderingContext2D;
            draw(g);
            const edge = new OffscreenCanvas(canvasW, canvasH), e = edge.getContext("2d")!;
            for (let i = 0; i < 24; i += 1) e.drawImage(alone, Math.cos((i / 12) * Math.PI) * line, Math.sin((i / 12) * Math.PI) * line);
            e.globalCompositeOperation = "source-in";
            e.fillStyle = colour;
            e.fillRect(0, 0, canvasW, canvasH);
            e.globalCompositeOperation = "destination-out";
            e.drawImage(alone, 0, 0);
            ctx.drawImage(edge, 0, 0);
          };
          const inner = ({ of, part }: { of: Branch; part: RigPart }) => (g: CanvasRenderingContext2D) => drawPartAlone(g, part, mulM(v.m, of.m), of.timeline, of.frame);
          if (!litIn) { outlined((g) => drawPartAlone(g, litPart, v.m), "#fff200", 1.6 * density); return; }
          if (litMate) outlined(inner(litMate), "#1e7bff", 0.8 * density);
          outlined(inner(litIn), "#1e7bff", 1.6 * density);
        }} />
    );
  })();

  if (embedded) {
    // In place: the stage over the scene's canvas area; the scene's own timeline panel in its timeline row.
    return (
      <>
        {createPortal(
          <div data-testid="native-editor" className="cb-native-inplace-stage" style={{ position: "absolute", inset: 0, background: rigging ? "rgba(255,255,255,.66)" : "transparent", overflow: "hidden" }}
            // A symbol dragged from the Library (⌘L) onto the pose: a new layer with it, as Animate does.
            // Pictures from the computer: a new layer each.
            onDragOver={(event) => { if (event.dataTransfer.types.includes("application/x-cb-native-symbol") || event.dataTransfer.types.includes("application/x-cb-movement") || filesOver(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; } }}
            onDrop={(event) => { const item = event.dataTransfer.getData("application/x-cb-native-symbol"); if (item) { event.preventDefault(); libActionsRef.current.add(item); return; } const movement = event.dataTransfer.getData("application/x-cb-movement"); if (movement) { event.preventDefault(); void putMovementRef.current(movement); return; } if (filesOver(event)) { event.preventDefault(); void dropPictures(Array.from(event.dataTransfer.files), event.clientX, event.clientY); } }}
            // For the headless tests: the last message, the picked part (layer, part, its X / Y) and point editing, which no panel shows here.
            data-note={note || outsideNote || ""} data-point-mode={pointMode ? "on" : "off"}
            // ...and the view: the open level -> canvas pixels, canvas pixels per CSS pixel, and whether it is placed on the scene yet.
            // `frame`: where the open level's own framing (its first frame's ink with a margin, as the stage once showed it) lies on the stage,
            // in CSS pixels from the stage's top left, so tests can still point at "the middle of the pose" wherever it now stands.
            data-view={(() => {
              const v = viewOf(canvasW, canvasH), k = canvasW / stageCss.w, s0 = Math.min(canvasW / (view.w * 1.15), canvasH / (view.h * 1.15));
              const a = onCanvas(v, [view.x + view.w / 2 - canvasW / 2 / s0, view.y + view.h / 2 - canvasH / 2 / s0]), b = onCanvas(v, [view.x + view.w / 2 + canvasW / 2 / s0, view.y + view.h / 2 + canvasH / 2 / s0]);
              return JSON.stringify({ m: v.m, k, placed: Boolean(placeM), frame: [Math.min(a[0], b[0]) / k, Math.min(a[1], b[1]) / k, Math.abs(b[0] - a[0]) / k, Math.abs(b[1] - a[1]) / k] });
            })()}
            data-picked={(() => { const el = elIndex != null && shown?.layers[layerIndex] ? resolveElements(shown.layers[layerIndex], frame)[elIndex] : undefined; return el ? JSON.stringify({ layer: layerIndex, el: elIndex, x: Math.round(el.m[4] * 100) / 100, y: Math.round(el.m[5] * 100) / 100, count: selected().length }) : ""; })()}>
            {stageEl}
            {rigEl}
          </div>, embedded.stage)}
        {panelEl && createPortal(panelEl, embedded.timeline)}
        {swapOpen?.arm && swap && <SwapPanel key="arm" own={armPanelCards(armBrowse ? armBrowse.cards : armCards.cards)} others={armPanelCards(armOthers.cards, true)} partOptions={armBrowse ? "colours" : false} busy={armBrowse ? armBrowse.busy : armCards.busy || armOthers.busy}
          browsing={armBrowse?.characterId ?? null} onBrowse={browseArms}
          what={`poses of ${swap.character.name} with a ${swapOpen.name}`}
          onPick={(picked, choices) => { const card = (armBrowse ? armBrowse.cards : armCards.cards).find((c) => c.key === picked.key); if (card) void doArmSwap(card, choices); }} onClose={closeSwap}
          onUndo={doUndo} onRedo={doRedo} />}
        {swapOpen && !swapOpen.arm && swap && <SwapPanel key="part" own={swapPanelCards(swapBrowse ? swapBrowse.cards : swapCards.own)} others={swapPanelCards(swapCards.others, true)} busy={swapBrowse ? swapBrowse.busy : swapCards.busy}
          what={`poses of ${swap.character.name} with a part named ${swapOpen.name}`} browsing={swapBrowse?.characterId ?? null} onBrowse={browseSwap}
          onPick={(picked, choices) => { const card = (swapBrowse ? swapBrowse.cards : swapCards.own).find((c) => c.key === picked.key); if (card) void doSwap(card, choices); }} onClose={closeSwap}
          onUndo={doUndo} onRedo={doRedo} />}
        {symbolName != null && createPortal(<SymbolPropertiesDialog title="Convert to Symbol" initial={symbolName} onCancel={() => setSymbolName(null)}
          onOk={(name) => { setSymbolName(null); makeSymbol(name); }} />, document.body)}
        {partMenu && createPortal(<PartMenu x={partMenu.x} y={partMenu.y} hasPart={partMenu.hasPart} canSwap symbols canRig={Boolean(rig)} moveUpFrom={partMenu.hasPart ? moveUpFrom : undefined} putBackInto={partMenu.hasPart ? putBackInto : undefined} onAction={(action) => partActionRef.current(action)} />, document.body)}
      </>
    );
  }
  return (
    <div data-testid="native-editor" style={{ display: "grid", gap: 8 }}>
      {toolbarEl()}
      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
        {stageEl}
        {sideEl()}
      </div>
      {libMenuEl()}
      {timelineEl()}
    </div>
  );
}
