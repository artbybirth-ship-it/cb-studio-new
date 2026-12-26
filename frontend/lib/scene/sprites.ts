/**
 * Characters as pictures while a finger moves something (phone app only; components/StageCanvas.tsx decides when).
 *
 * A character is some hundreds of shapes, and the canvas paints every character again for each step of a drag, a scale or a
 * pinch: too much for a phone's graphics chip with several on the stage. So each one is painted once when the gesture starts,
 * and that picture is moved, turned and scaled until the fingers lift; then everything is painted properly again. One that does
 * not move looks as before (its picture lies on the same whole pixels); one made bigger is a little soft until the gesture ends.
 *
 * While the scene plays (`steady`), only a character that shows the same frame as in the picture before (a still pose, one that
 * has played once and holds) is shown this way; one that moves its own parts is painted anew each frame, as always.
 */
import { BOX_H, BOX_W, type Fit, type NativeCharacter } from "../native/character";

type Ctx = CanvasRenderingContext2D;
/** `at`: the character's box to the canvas, as the picture was made. `drawn`: the box to the picture's pixels (before `x`, `y`, its corner). */
type Sprite = { canvas: HTMLCanvasElement; stamp: string; at: DOMMatrix; drawn: DOMMatrix; x: number; y: number; sharpness: number };

/** Painted again, sharper, once it is shown this many times bigger than its picture. */
const TOO_SOFT = 2.5;
const MAX_SIDE = 4096;
const sharpnessOf = (m: DOMMatrix) => Math.sqrt(Math.abs(m.a * m.d - m.b * m.c));
const sameMatrix = (a: DOMMatrix, b: DOMMatrix) => a.a === b.a && a.b === b.b && a.c === b.c && a.d === b.d && a.e === b.e && a.f === b.f;

export class GestureSprites {
  private kept = new Map<NativeCharacter, Sprite>();
  private seen = new Map<NativeCharacter, string>();
  /** `soft`: how many times bigger than its picture a character may be shown. */
  constructor(private soft = TOO_SOFT, private steady = false) {}

  /** Paints the character's picture; `stamp` says what it looks like (another look is another picture). False: paint it as usual. */
  draw(ctx: Ctx, handle: NativeCharacter, boxToCanvas: DOMMatrix, seekMs: number, fit: Fit | null, stamp: string): boolean {
    const wanted = sharpnessOf(boxToCanvas);
    if (!(wanted > 1e-6)) return false; // squeezed flat
    if (this.steady && this.seen.get(handle) !== stamp) { this.seen.set(handle, stamp); return false; }
    let sprite = this.kept.get(handle);
    if (!sprite || sprite.stamp !== stamp || wanted > sprite.sharpness * this.soft) {
      const made = this.make(ctx, handle, boxToCanvas, seekMs, fit, stamp, sprite);
      if (!made) return false;
      this.kept.set(handle, made);
      sprite = made;
    }
    ctx.save();
    if (sprite.at === sprite.drawn && sameMatrix(sprite.at, boxToCanvas)) ctx.setTransform(1, 0, 0, 1, sprite.x, sprite.y);
    else ctx.setTransform(boxToCanvas.multiply(sprite.drawn.inverse()).translate(sprite.x, sprite.y));
    ctx.drawImage(sprite.canvas, 0, 0);
    ctx.restore();
    return true;
  }

  private make(ctx: Ctx, handle: NativeCharacter, at: DOMMatrix, seekMs: number, fit: Fit | null, stamp: string, old?: Sprite): Sprite | null {
    const ink = handle.extent(seekMs, fit);
    // Nothing painted, or art so far out that its end was not found.
    if (!ink || ink.x0 < -0.98 || ink.y0 < -0.98 || ink.x1 > 1.98 || ink.y1 > 1.98) return null;
    const room = 8; // box units: the ink is looked for on a small drawing
    const xs: number[] = [], ys: number[] = [];
    for (const u of [ink.x0 * BOX_W - room, ink.x1 * BOX_W + room]) for (const v of [ink.y0 * BOX_H - room, ink.y1 * BOX_H + room]) {
      const p = at.transformPoint(new DOMPoint(u, v));
      xs.push(p.x); ys.push(p.y);
    }
    const left = Math.min(...xs), top = Math.min(...ys), w = Math.max(...xs) - left, h = Math.max(...ys) - top;
    // Zoomed far in, a character is much bigger than the screen: its picture stays within a screen and a half.
    const most = ctx.canvas.width * ctx.canvas.height * 1.5;
    const k = Math.min(1, Math.sqrt(most / Math.max(1, w * h)), MAX_SIDE / Math.max(1, w, h));
    const sharpness = sharpnessOf(at) * k;
    if (old?.stamp === stamp && sharpness < old.sharpness * Math.min(1.5, this.soft)) return old; // it cannot get much sharper
    const drawn = k === 1 ? at : new DOMMatrix().scale(k).multiply(at);
    const x = Math.floor(left * k) - 2, y = Math.floor(top * k) - 2;
    const canvas = old?.canvas ?? document.createElement("canvas");
    canvas.width = Math.ceil((left + w) * k) + 2 - x; canvas.height = Math.ceil((top + h) * k) + 2 - y;
    const to = canvas.getContext("2d");
    if (!to) return null;
    handle.drawInto(to, new DOMMatrix().translate(-x, -y).multiply(drawn), seekMs, fit);
    return { canvas, stamp, at, drawn, x, y, sharpness };
  }

  /** The gesture or playback is over: the pictures' memory is given back at once. */
  clear() {
    for (const { canvas } of this.kept.values()) { canvas.width = 0; canvas.height = 0; }
    this.kept.clear();
    this.seen.clear();
  }
}
