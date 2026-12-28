/**
 * Animate's width profiles (a stroke's <VariablePointWidth>: the lines that are thin and pointed at their ends and thick between), as the
 * filled outline of each line. A marker is [where along the line (0…1), left, right, corner]: each side's width there, as a share of the
 * line's weight. Between a corner and a smooth marker the width swells as an arc does (quickly from the corner, level at the smooth one);
 * between two smooth ones it eases both ways; between two corners it is straight.
 */
export type WidthMarker = [number, number, number, boolean?];
type Cmds = ReadonlyArray<ReadonlyArray<string | number>>;
type P = [number, number];

/** Points along the line (curves cut finely), without the ones that repeat. */
function flatten(cmds: Cmds): P[] {
  const out: P[] = [];
  let x = 0, y = 0;
  const push = (px: number, py: number) => { const last = out[out.length - 1]; if (!last || Math.hypot(px - last[0], py - last[1]) > 1e-4) out.push([px, py]); };
  for (const c of cmds) {
    const n = c as number[];
    if (c[0] === "M" || c[0] === "L") push(n[1], n[2]);
    else if (c[0] === "Q" || c[0] === "C") {
      const cubic = c[0] === "C", ex = n[cubic ? 5 : 3], ey = n[cubic ? 6 : 4];
      const rough = Math.hypot(n[1] - x, n[2] - y) + Math.hypot(ex - n[1], ey - n[2]);
      const steps = Math.max(4, Math.min(64, Math.ceil(rough / 1.5)));
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps, u = 1 - t;
        if (cubic) push(u * u * u * x + 3 * u * u * t * n[1] + 3 * u * t * t * n[3] + t * t * t * ex, u * u * u * y + 3 * u * u * t * n[2] + 3 * u * t * t * n[4] + t * t * t * ey);
        else push(u * u * x + 2 * u * t * n[1] + t * t * ex, u * u * y + 2 * u * t * n[2] + t * t * ey);
      }
    } else continue; // "Z": the line's own points close it
    x = n[n.length - 2]; y = n[n.length - 1];
  }
  return out;
}

function sideAt(markers: readonly WidthMarker[], u: number, side: 1 | 2): number {
  if (u <= markers[0][0]) return markers[0][side];
  for (let i = 1; i < markers.length; i += 1) {
    const a = markers[i - 1], b = markers[i];
    if (u > b[0]) continue;
    const t = b[0] > a[0] ? (u - a[0]) / (b[0] - a[0]) : 1;
    const eased = a[3] && b[3] ? t : a[3] ? Math.sin((t * Math.PI) / 2) : b[3] ? 1 - Math.cos((t * Math.PI) / 2) : (1 - Math.cos(t * Math.PI)) / 2;
    return a[side] + (b[side] - a[side]) * eased;
  }
  return markers[markers.length - 1][side];
}

/** The outline of one line of weight `weight` with these width markers, as SVG path data ("" for a line with no length). */
export function widthOutline(cmds: Cmds, weight: number, markers: readonly WidthMarker[]): string {
  const rough = flatten(cmds);
  if (rough.length < 2 || !markers.length) return "";
  // Points close enough that the width changes smoothly, also along straight runs.
  let length = 0;
  for (let i = 1; i < rough.length; i += 1) length += Math.hypot(rough[i][0] - rough[i - 1][0], rough[i][1] - rough[i - 1][1]);
  const step = Math.max(0.25, length / 160);
  const pts: P[] = [rough[0]];
  for (let i = 1; i < rough.length; i += 1) {
    const [ax, ay] = rough[i - 1], [bx, by] = rough[i], parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 1; k <= parts; k += 1) pts.push([ax + ((bx - ax) * k) / parts, ay + ((by - ay) * k) / parts]);
  }
  const left: string[] = [], right: string[] = [];
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x, y] = pts[i];
    if (i) s += Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    const before = pts[Math.max(0, i - 1)], after = pts[Math.min(pts.length - 1, i + 1)];
    const tx = after[0] - before[0], ty = after[1] - before[1], l = Math.hypot(tx, ty) || 1;
    const u = Math.min(1, s / length), a = sideAt(markers, u, 1) * weight, b = sideAt(markers, u, 2) * weight;
    left.push(`${(x - (ty / l) * a).toFixed(2)} ${(y + (tx / l) * a).toFixed(2)}`);
    right.push(`${(x + (ty / l) * b).toFixed(2)} ${(y - (tx / l) * b).toFixed(2)}`);
  }
  return `M${left.join(" L")} L${right.reverse().join(" L")}Z`;
}
