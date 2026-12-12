/**
 * The Eraser (E) on an Animate shape (lib/fla/xfl ShapeElement) inside a character: lib/eraser's cut, in the open level's units (`m`
 * places the shape there), written back as the shape's own fill outlines and lines. Outlines the eraser did not reach stay as they were.
 */
import type { Cmd, Matrix, Path, ShapeElement, Stroke } from "../fla/xfl";
import type { DrawPath } from "@/types";
import { drawingShapes } from "../drawStroke";
import { eraseFill, eraseLine, type EraseMode, type EraserTrail } from "../eraser";
import { orientPiece, pathsFromD } from "../expand";
import { cmdsOfDrawPath, drawPathOf, invertMatrix, lineStyleOf } from "./drawShape";

/** A path that holds several outlines as one path each. */
const single = (paths: Path[]): Path[] => paths.flatMap((cmds) => {
  if (cmds.filter((c) => c[0] === "M").length < 2) return [cmds];
  const out: Cmd[][] = [];
  for (const cmd of cmds) { if (cmd[0] === "M") out.push([]); out[out.length - 1]?.push(cmd); }
  return out;
});
const nextKey = (record: Record<number, unknown>) => Math.max(0, ...Object.keys(record).map(Number).filter(Number.isFinite)) + 1;

/** The shape after the eraser (its fills and lines may all be gone), or null when nothing of it was taken. */
export function eraseShape(shape: ShapeElement, m: Matrix, trail: EraserTrail, mode: EraseMode): ShapeElement | null {
  if (Math.abs(m[0] * m[3] - m[1] * m[2]) < 1e-9) return null;
  const back = invertMatrix(m), grow = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  let changed = false;
  let fills = shape.fills, strokes = shape.strokes;
  const fillStyles = { ...shape.fillStyles }, strokeStyles = { ...shape.strokeStyles };
  if (mode !== "stroke") fills = shape.fills.flatMap((fill) => {
    const paths = single(fill.paths), left = eraseFill(paths.map((c) => drawPathOf(c, m)), "evenodd", trail);
    if (!left) return [fill];
    changed = true;
    return left.length ? [{ ...fill, paths: left.map((one) => (typeof one === "number" ? paths[one] : cmdsOfDrawPath(one, back, true))) }] : [];
  });
  if (mode !== "fill") {
    const drawn: ShapeElement["fills"] = [];
    strokes = shape.strokes.flatMap((stroke) => {
      const { style } = stroke, paths = single(stroke.paths);
      // A line with a width shape is drawn as a filled outline: what is left of it stays that outline, so its taper does not start anew.
      if (style.line?.profile && style.line.profile !== "uniform") {
        const kept: Path[] = [];
        for (const cmds of paths) {
          const loops = drawingShapes(lineStyleOf(style), [drawPathOf(cmds, m)].map((path) => scaled(path, 1 / grow))).shapes
            .flatMap((one) => orientPiece(pathsFromD(one.d).filter((p) => p.anchors.length > 1).map((p) => ({ ...p, closed: true })))).map((path) => scaled(path, grow));
          const left = eraseFill(loops, "nonzero", trail, true);
          if (!left) { kept.push(cmds); continue; }
          changed = true;
          const outline = left.map((one) => cmdsOfDrawPath(typeof one === "number" ? loops[one] : one, back, true));
          if (outline.length) { drawn.push({ style: style.fill, paths: outline }); fillStyles[nextKey(fillStyles)] = style.fill; }
        }
        return kept.length ? [{ ...stroke, paths: kept }] : [];
      }
      // Its arrowheads stay with the pieces that still have its start or its end.
      const arrows = Boolean(style.line?.arrowStart || style.line?.arrowEnd), groups = new Map<string, { style: Stroke; paths: Path[] }>();
      let cut = false;
      for (const cmds of paths) {
        const pieces = eraseLine(drawPathOf(cmds, m), trail, (style.w / 2) * grow, style.caps !== "none");
        if (pieces) cut = true;
        for (const piece of pieces || [{ path: null, start: true, end: true }]) {
          const key = arrows ? `${piece.start}|${piece.end}` : "", written = piece.path ? cmdsOfDrawPath(piece.path, back, false) : cmds;
          const had = groups.get(key);
          if (had) { had.paths.push(written); continue; }
          const own: Stroke = !arrows || (piece.start && piece.end) ? style : { ...style, line: { ...style.line, arrowStart: piece.start ? style.line?.arrowStart : undefined, arrowEnd: piece.end ? style.line?.arrowEnd : undefined } };
          if (own !== style) strokeStyles[nextKey(strokeStyles)] = own;
          groups.set(key, { style: own, paths: [written] });
        }
      }
      if (!cut) return [stroke];
      changed = true;
      return [...groups.values()].map((group) => ({ ...stroke, ...group }));
    });
    if (drawn.length) fills = [...fills, ...drawn];
  }
  return changed ? { ...shape, fills, strokes, fillStyles, strokeStyles } : null;
}

const scaled = (path: DrawPath, k: number): DrawPath => ({ ...path, anchors: path.anchors.map((a) => ({ x: a.x * k, y: a.y * k, inX: a.inX * k, inY: a.inY * k, outX: a.outX * k, outY: a.outY * k })) });
