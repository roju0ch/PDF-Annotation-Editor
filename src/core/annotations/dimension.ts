import type { Matrix, Point } from "../viewport";
import type { PdfRect } from "./model";

export type Unit = "mm" | "cm" | "m";
export type Direction = "parallel" | "horizontal" | "vertical";
export type DimensionStyle = {
  direction: Direction;
  unit: Unit;
  swiss: boolean;
};
export type Dimension = DimensionStyle & {
  start: Point;
  end: Point;
  /** Signed distance from start to dimension line, in unrotated PDF space. */
  offset: number;
  /** Scale denominator and physical points per PDF user unit. */
  scale: number;
  userUnit: number;
  /** Orientation when the axes were chosen. Rotating the page rotates the entire object. */
  rotation: number;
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
const mmPerPoint = 25.4 / 72;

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

function axes(d: Dimension) {
  const right = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ][((Math.round(d.rotation / 90) % 4) + 4) % 4];
  const up = normal(right);
  const v = delta(d.start, d.end);
  const magnitude = Math.hypot(v.x, v.y);
  const axis =
    d.direction === "horizontal"
      ? right
      : d.direction === "vertical"
        ? up
        : magnitude
          ? { x: v.x / magnitude, y: v.y / magnitude }
          : right;
  // Keep the caption legible for either drawing order, without flipping the offset.
  const reverse =
    dot(axis, right) < 0 || (dot(axis, right) === 0 && dot(axis, up) < 0);
  const tangent = reverse ? { x: -axis.x, y: -axis.y } : axis;
  return {
    axis,
    perpendicular: normal(axis),
    tangent,
    length: d.direction === "parallel" ? magnitude : dot(v, axis),
  };
}

export function placeLine(d: Dimension, point: Point): Dimension {
  return { ...d, offset: dot(delta(d.start, point), axes(d).perpendicular) };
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
  const origin = shift(shift(middle, above, 4 * pt), tangent, -width / 2);
  const left = shift(shift(origin, tangent, -pt), above, -pt);
  const right = shift(left, tangent, width + 2 * pt);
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
  return d.direction === "parallel"
    ? next
    : placeLine(next, dimensionGeometry(d).middle);
}
