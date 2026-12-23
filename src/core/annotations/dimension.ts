import type { Matrix, Point } from "../viewport";
import type { PdfRect } from "./model";

export type Unit = "mm" | "cm" | "m";
export type Direction = "parallel" | "horizontal" | "vertical";
export type DimensionStyle = {
  direction: Direction;
  unit: Unit;
  swiss: boolean;
};
export type DimensionSettings = DimensionStyle & {
  /** Scale denominator and physical points per PDF user unit. */
  scale: number;
  userUnit: number;
  /** Orientation when the axes were chosen. Rotating the page rotates the entire object. */
  rotation: number;
};
export type Dimension = DimensionSettings & {
  start: Point;
  end: Point;
  /** Signed distance from start to dimension line, in unrotated PDF space. */
  offset: number;
  /** Fixed unit vector in PDF space for an oblique projected measurement. */
  axis?: Point;
  /** Caption rows start at 0 above the line and -1 below it. */
  labelRow?: number;
};
export const defaultScale = 100;
export const unitMM = { mm: 1, cm: 10, m: 1000 };
export const userUnit = (m: Matrix) => Math.hypot(m[0], m[1]);
export const validScale = (n: number) =>
  Number.isFinite(n) && n >= 0.001 && n <= 1e7;
export const scaleLabel = (scale: number) =>
  "1:" + Number(scale.toPrecision(7));

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const delta = (a: Point, b: Point) => ({ x: b.x - a.x, y: b.y - a.y });
export const shift = (p: Point, by: Point, factor = 1) => ({
  x: p.x + by.x * factor,
  y: p.y + by.y * factor,
});
const normal = (v: Point) => ({ x: -v.y, y: v.x });
export const mmPerPoint = 25.4 / 72;

export function calibrate(
  a: Point,
  b: Point,
  referenceMM: number,
  pageUnit: number,
) {
  const length = Math.hypot(b.x - a.x, b.y - a.y) * pageUnit;
  const scale = referenceMM / (length * mmPerPoint);
  if (!(length > 0) || !validScale(scale))
    throw new Error(
      "Referenzstrecke und Referenzlänge müssen einen gültigen Massstab ergeben.",
    );
  return scale;
}

const superscript = "⁰¹²³⁴⁵⁶⁷⁸⁹";
export function dimensionLabel(mm: number, unit: Unit, swiss: boolean) {
  if (!swiss) {
    const digits = { mm: 0, cm: 1, m: 2 }[unit];
    const step = unit === "m" ? 10 : 1;
    const rounded = Math.round(mm / step) * step;
    return (rounded / unitMM[unit]).toFixed(digits) + " " + unit;
  }
  // Swiss plan notation uses centimetres below one metre and a raised mm digit.
  const whole = Math.round(mm);
  const cm = Math.floor(whole / 10);
  const base = cm < 100 ? String(cm) : (cm / 100).toFixed(2);
  return base + (whole % 10 ? superscript[whole % 10] : "");
}

/** PDF page rotations are quarter turns. Keep perpendicular axes exact. */
export function rotateAxis({ x, y }: Point, degrees: number) {
  return [
    { x, y },
    { x: -y, y: x },
    { x: -x, y: -y },
    { x: y, y: -x },
  ][((Math.round(degrees / 90) % 4) + 4) % 4];
}

function axes(d: Dimension) {
  const right = rotateAxis({ x: 1, y: 0 }, d.rotation);
  const up = normal(right);
  const v = delta(d.start, d.end);
  const magnitude = Math.hypot(v.x, v.y);
  const axis =
    d.direction === "horizontal"
      ? right
      : d.direction === "vertical"
        ? up
        : (d.axis ??
          (magnitude ? { x: v.x / magnitude, y: v.y / magnitude } : right));
  // Keep the caption legible for either drawing order, without flipping the offset.
  const reverse =
    dot(axis, right) < 0 || (dot(axis, right) === 0 && dot(axis, up) < 0);
  const tangent = reverse ? { x: -axis.x, y: -axis.y } : axis;
  return {
    axis,
    perpendicular: normal(axis),
    tangent,
    length: d.direction === "parallel" && !d.axis ? magnitude : dot(v, axis),
  };
}

export function placeLine(d: Dimension, point: Point): Dimension {
  return { ...d, offset: dot(delta(d.start, point), axes(d).perpendicular) };
}

const rowPitch = 12; // physical points between caption baselines

/** Use the first two picks before sorting. Keep each original witness point,
 * even if it is off the axis. An invalid chain has no partial result. */
export function dimensionChain(
  points: readonly Point[],
  settings: DimensionSettings,
  placement = points[0],
): Dimension[] {
  if (points.length < 2) return [];
  const [start, end] = points;
  const { axis, tangent } = axes({ ...settings, start, end, offset: 0 });
  const above = normal(tangent);
  const sorted = points
    .map((point) => ({
      point,
      at: dot(delta(start, point), axis),
      height: dot(delta(placement, point), above) * settings.userUnit,
    }))
    .sort((a, b) => a.at - b.at);
  const result: Dimension[] = [];
  const topRows: number[] = [],
    bottomRows: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1],
      b = sorted[i];
    // Allow for floating-point noise when projecting perpendicular points.
    if (!(b.at - a.at > 1e-8)) return [];
    const d = placeLine(
      {
        ...settings,
        start: a.point,
        end: b.point,
        offset: 0,
        ...(settings.direction === "parallel" ? { axis } : {}),
      },
      placement,
    );
    // Another annotation can paint its witness over this caption. Check the
    // witnesses under its full width, then stagger on the clearer side.
    const halfWidth = dimensionGeometry(d).labelWidth / 2;
    const center = (a.at + b.at) / 2;
    const left = center - halfWidth,
      right = center + halfWidth;
    let top = 0,
      bottom = 0,
      j = i;
    while (j > 0 && sorted[j - 1].at >= left) j--;
    for (; j < sorted.length && sorted[j].at <= right; j++) {
      top = Math.max(top, sorted[j].height);
      bottom = Math.max(bottom, -sorted[j].height);
    }
    const rows = top > bottom ? bottomRows : topRows;
    let row = Math.max(0, Math.ceil((Math.min(top, bottom) - 3) / rowPitch));
    while (rows[row] > left) row++;
    rows[row] = right;
    const labelRow = top > bottom ? -row - 1 : row;
    result.push(labelRow ? { ...d, labelRow } : d);
  }
  return result;
}

export function dimensionGeometry(d: Dimension) {
  const { axis, perpendicular, tangent, length } = axes(d);
  const from = shift(d.start, perpendicular, d.offset);
  const to = shift(from, axis, length);
  const middle = shift(from, axis, length / 2);
  const mm = Math.abs(length) * d.userUnit * mmPerPoint * d.scale;
  const text = dimensionLabel(mm, d.unit, d.swiss);
  const pt = 1 / d.userUnit;
  const above = normal(tangent);
  const segments: [Point, Point][] = [[from, to]];
  for (const [point, tip] of [
    [d.start, from],
    [d.end, to],
  ]) {
    const sign = Math.sign(dot(delta(point, tip), perpendicular)) || 1;
    segments.push([point, shift(tip, perpendicular, sign * 3 * pt)]);
    const slash = shift(tangent, above);
    segments.push([shift(tip, slash, -2.5 * pt), shift(tip, slash, 2.5 * pt)]);
  }
  // Helvetica widths for the digits, decimal point, space and supported unit suffixes.
  const raised = superscript.indexOf(text.at(-1)!);
  const base = raised < 0 ? text : text.slice(0, -1);
  const fontSize = 10 * pt;
  const glyphWidths: Record<string, number> = {
    m: 0.833,
    c: 0.5,
    ".": 0.278,
    " ": 0.278,
  };
  const width =
    fontSize *
    ([...base].reduce((w, c) => w + (glyphWidths[c] ?? 0.556), 0) +
      (raised < 0 ? 0 : 0.556 * 0.7));
  const row = d.labelRow ?? 0;
  const height = ((row < 0 ? 0 : 4) + rowPitch * row) * pt;
  const origin = shift(shift(middle, above, height), tangent, -width / 2);
  const left = shift(shift(origin, tangent, -pt), above, -pt);
  const labelWidth = width + 2 * pt;
  const right = shift(left, tangent, labelWidth);
  const label = [
    left,
    right,
    shift(right, above, fontSize),
    shift(left, above, fontSize),
  ];
  const all = [...segments.flat(), ...label];
  const rect: PdfRect = [
    Math.min(...all.map((p) => p.x)) - pt,
    Math.min(...all.map((p) => p.y)) - pt,
    Math.max(...all.map((p) => p.x)) + pt,
    Math.max(...all.map((p) => p.y)) + pt,
  ];
  return {
    from,
    to,
    middle,
    mm,
    text,
    base,
    raised,
    segments,
    tangent,
    origin,
    label,
    labelWidth,
    rect,
    fontSize,
  };
}

export function dimensionHandles(d: Dimension) {
  return [d.start, d.end, dimensionGeometry(d).middle];
}

export function dragDimension(
  d: Dimension,
  index: number,
  by: Point,
): Dimension {
  if (index === 2)
    return { ...d, offset: d.offset + dot(by, axes(d).perpendicular) };
  const next =
    index === 0
      ? { ...d, start: shift(d.start, by) }
      : { ...d, end: shift(d.end, by) };
  // On fixed axes moving a witness point should not drag the dimension line along.
  return d.direction === "parallel" && !d.axis
    ? next
    : placeLine(next, dimensionGeometry(d).middle);
}
