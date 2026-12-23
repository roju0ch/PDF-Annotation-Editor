import type { Point } from "../viewport";
import { mmPerPoint, rotateAxis, shift } from "./dimension";
import type { PdfRect } from "./model";

export type Area = {
  points: Point[];
  scale: number;
  userUnit: number;
  rotation: number;
  /** A user-placed caption. Otherwise follow the interior of the polygon. */
  label?: Point;
  /** Keep translations out of the area calculation, even at rounding boundaries. */
  offset?: Point;
};

export type AreaHandle =
  { kind: "vertex" | "insert"; index: number } | { kind: "label" };

// Bound pairwise intersection checks both in live previews and on untrusted PDFs.
export const maxAreaPoints = 512;
export const areaOpacity = 0.14;
const cross = (a: Point, b: Point, c: Point) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Shoelace sum relative to the first point avoids cancellation far from (0,0). */
function twiceArea(points: Point[]) {
  let sum = 0;
  for (let i = 2; i < points.length; i++)
    sum += cross(points[0], points[i - 1], points[i]);
  return sum;
}

// Coordinate conversion can leave a tiny residual even for collinear clicks.
// Only use this tolerance to test orientation, never to round a measurement.
function turn(a: Point, b: Point, c: Point) {
  const det = cross(a, b, c);
  const span =
    Math.abs(b.x - a.x) +
    Math.abs(b.y - a.y) +
    Math.abs(c.x - a.x) +
    Math.abs(c.y - a.y);
  const epsilon =
    8 * Number.EPSILON * Math.max(Math.abs(a.x), Math.abs(a.y), span);
  return Math.abs(det) <= epsilon * span ? 0 : Math.sign(det);
}

function intersects(a: Point, b: Point, c: Point, d: Point) {
  // Include contact at an endpoint and overlapping collinear edges.
  if (
    Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) < Math.min(a.y, b.y)
  )
    return false;
  return (
    turn(a, b, c) * turn(a, b, d) <= 0 && turn(c, d, a) * turn(c, d, b) <= 0
  );
}

export function polygonError(points: Point[]) {
  const n = points.length;
  if (n < 3) return "Mindestens drei Eckpunkte setzen.";
  if (n > maxAreaPoints) return `Höchstens ${maxAreaPoints} Eckpunkte setzen.`;
  const crossing = "Kanten kreuzen sich. Punkt korrigieren.";
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n],
      c = points[(i + 2) % n];
    if (!Number.isFinite(a.x) || !Number.isFinite(a.y))
      return "Ungültiger Eckpunkt.";
    if (a.x === b.x && a.y === b.y) return "Eckpunkt bereits gesetzt.";
    // Adjacent edges may continue straight, but cannot double back.
    if (
      turn(a, b, c) === 0 &&
      (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > 0
    )
      return "Kanten liegen übereinander.";
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (intersects(a, b, points[j], points[(j + 1) % n])) return crossing;
    }
  }
  return Math.abs(twiceArea(points)) > 0
    ? null
    : "Die Fläche muss positiv sein.";
}

function crossings(points: Point[], y: number) {
  const xs: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (a.y > y !== b.y > y)
      xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  return xs;
}

export function insidePolygon(points: Point[], p: Point) {
  return crossings(points, p.y).filter((x) => x > p.x).length % 2 === 1;
}

/** The bounds centre can be outside a concave room. Use the widest interior
 * interval at mid-height instead. */
function labelPosition(a: Area) {
  if (a.label) return a.label;
  const points = a.points.map((p) => rotateAxis(p, -a.rotation));
  const ys = points.map((p) => p.y);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const xs = crossings(points, y).sort((a, b) => a - b);
  let x = points[0].x,
    width = 0;
  for (let i = 1; i < xs.length; i += 2) {
    if (xs[i] - xs[i - 1] > width) {
      width = xs[i] - xs[i - 1];
      x = (xs[i] + xs[i - 1]) / 2;
    }
  }
  return rotateAxis({ x, y }, a.rotation);
}

export function areaGeometry(a: Area) {
  const metresPerUnit = (a.userUnit * mmPerPoint * a.scale) / 1000;
  const squareMetres = (Math.abs(twiceArea(a.points)) / 2) * metresPerUnit ** 2;
  const text = (Math.round(squareMetres * 100) / 100).toFixed(2) + " m²";
  const { offset } = a;
  const points = offset ? a.points.map((p) => shift(p, offset)) : a.points;
  const position = labelPosition(a);
  const center = offset ? shift(position, offset) : position;
  const pt = 1 / a.userUnit;
  const fontSize = 11 * pt;
  const tangent = rotateAxis({ x: 1, y: 0 }, a.rotation);
  const up = { x: -tangent.y, y: tangent.x };
  // Helvetica Bold digits, decimal point, space, m and superior two.
  const half =
    (fontSize * ((text.length - 4) * 0.556 + 0.278 * 2 + 0.889 + 0.333)) / 2;
  const origin = shift(shift(center, tangent, -half), up, -0.35 * fontSize);
  const label = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) =>
    shift(shift(center, tangent, x * (half + 3 * pt)), up, y * 7 * pt),
  );
  const xs = [...points, ...label].map((p) => p.x);
  const ys = [...points, ...label].map((p) => p.y);
  const rect: PdfRect = [
    Math.min(...xs) - pt,
    Math.min(...ys) - pt,
    Math.max(...xs) + pt,
    Math.max(...ys) + pt,
  ];
  return {
    points,
    squareMetres,
    text,
    center,
    label,
    origin,
    tangent,
    fontSize,
    rect,
  };
}

function midEdge(points: Point[], i: number) {
  const a = points[i],
    b = points[(i + 1) % points.length];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export function areaHandles(points: Point[], pixelsPerUnit: number) {
  const handles = points.map((point, index) => ({
    kind: "vertex" as const,
    index,
    point,
  }));
  const inserts = points.flatMap((p, index) => {
    const q = points[(index + 1) % points.length];
    // Leave room to grab the vertices on short edges. Zoom to reveal the plus.
    if (
      points.length >= maxAreaPoints ||
      Math.hypot(p.x - q.x, p.y - q.y) * pixelsPerUnit < 36
    )
      return [];
    return [{ kind: "insert" as const, index, point: midEdge(points, index) }];
  });
  return [...handles, ...inserts];
}

export function areaHandleAt(
  a: Area,
  p: Point,
  zoom: number,
): AreaHandle | undefined {
  const g = areaGeometry(a);
  const pixelsPerUnit = a.userUnit * zoom;
  const distance = (q: Point) =>
    Math.hypot(p.x - q.x, p.y - q.y) * pixelsPerUnit;
  let closest = 14;
  let handle: AreaHandle | undefined;
  for (const { kind, index, point } of areaHandles(g.points, pixelsPerUnit)) {
    const d = distance(point);
    if (d <= closest) {
      closest = d;
      handle = { kind, index };
    }
  }
  if (
    distance(g.center) < Math.min(closest, 10) ||
    (!handle && insidePolygon(g.label, p))
  )
    return { kind: "label" };
  return handle;
}

export function dragArea(a: Area, handle: AreaHandle, by: Point): Area {
  if (handle.kind === "label")
    return { ...a, label: shift(labelPosition(a), by) };
  const points = a.points.slice();
  const i = handle.index;
  if (handle.kind === "insert")
    points.splice(i + 1, 0, shift(midEdge(points, i), by));
  else points[i] = shift(points[i], by);
  return { ...a, points };
}
