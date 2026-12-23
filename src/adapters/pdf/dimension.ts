import * as mupdf from "mupdf";
import {
  defaultScale,
  dimensionGeometry,
  scaleLabel,
  unitMM,
  userUnit,
  validScale,
  type Dimension,
  type Direction,
  type Unit,
} from "../../core/annotations/dimension";
import type { Point } from "../../core/viewport";

// MuPDF stores PDF real numbers as float32. A rounded scale or witness point
// can change the last digit when only the line offset is edited. Keep the
// original precision in our private fields. /L and /Measure stay PDF numbers.
export function decimal(value: mupdf.PDFObject) {
  if (!value.isString()) return NaN;
  const text = value.asString();
  return text.length && text.length <= 25 ? Number(text) : NaN;
}
const scaleKey = "PAEScale";
export function pageScale(page: mupdf.PDFObject) {
  const value = decimal(page.get(scaleKey));
  return validScale(value) ? value : defaultScale;
}
export function setPageScale(
  doc: mupdf.PDFDocument,
  page: mupdf.PDFObject,
  scale: number,
) {
  if (!validScale(scale)) throw new Error("Ungültiger Massstab.");
  page.put(scaleKey, doc.newString(String(scale)));
}

function valid(d: Dimension) {
  return (
    validScale(d.scale) &&
    Number.isFinite(d.userUnit) &&
    d.userUnit > 0 &&
    Number.isInteger(d.rotation) &&
    d.rotation % 90 === 0 &&
    ["mm", "cm", "m"].includes(d.unit) &&
    typeof d.swiss === "boolean" &&
    ["horizontal", "vertical", "parallel"].includes(d.direction) &&
    (d.axis === undefined ||
      (d.direction === "parallel" &&
        Math.abs(Math.hypot(d.axis.x, d.axis.y) - 1) < 1e-10)) &&
    (d.labelRow === undefined ||
      (Number.isInteger(d.labelRow) && d.labelRow !== 0)) &&
    [d.start.x, d.start.y, d.end.x, d.end.y, d.offset].every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 100000,
    )
  );
}

// Ordinary Line annotations and unknown or incomplete versions stay read-only.
export function readDimension(
  a: mupdf.PDFAnnotation,
  pageUnit: number,
): Dimension | undefined {
  const object = a.getObject();
  const data = object.get("PAEDimension");
  if (!data.isDictionary()) return;
  const version = data.get("V").asNumber();
  if (
    (version !== 1 && version !== 2) ||
    object.get("IT").asName() !== "LineDimension" ||
    !object.get("AP", "N").isStream() ||
    !data.get("Points").isArray() ||
    data.get("Points").length !== 4 ||
    !data.get("Rotation").isInteger() ||
    !data.get("Swiss").isBoolean()
  )
    return;
  const points = data.get("Points");
  const d: Dimension = {
    start: { x: decimal(points.get(0)), y: decimal(points.get(1)) },
    end: { x: decimal(points.get(2)), y: decimal(points.get(3)) },
    offset: decimal(data.get("Offset")),
    rotation: data.get("Rotation").asNumber(),
    scale: decimal(data.get("Scale")),
    userUnit: pageUnit,
    direction: data.get("Direction").asName() as Direction,
    unit: data.get("Unit").asName() as Unit,
    swiss: data.get("Swiss").asBoolean(),
  };
  if (version === 2) {
    const axis = data.get("Axis");
    const row = data.get("LabelRow");
    if (!axis.isNull()) {
      if (!axis.isArray() || axis.length !== 2) return;
      d.axis = { x: decimal(axis.get(0)), y: decimal(axis.get(1)) };
    }
    if (!row.isNull()) {
      if (!row.isInteger()) return;
      d.labelRow = row.asNumber();
    }
    if (d.direction === "parallel" ? !d.axis : !d.labelRow) return;
  }
  if (!valid(d)) return;
  const { from, to, mm, rect } = dimensionGeometry(d);
  // A third-party editor may have moved /L without updating our witness points.
  const line = object.get("L");
  if (
    mm > 0 &&
    rect.every((n) => Math.abs(n) <= 100000) &&
    line.length === 4 &&
    [from.x, from.y, to.x, to.y].every(
      (n, i) =>
        line.get(i).isNumber() && Math.abs(line.get(i).asNumber() - n) < 0.05,
    )
  )
    return d;
}

// PDF real numbers cannot use exponential notation.
export const numbers = (...values: number[]) =>
  values.map((n) => Number(n.toFixed(6))).join(" ");
export const xy = (p: Point) => numbers(p.x, p.y);

export function writeMeasure(
  doc: mupdf.PDFDocument,
  object: mupdf.PDFObject,
  d: Pick<Dimension, "unit" | "scale" | "userUnit">,
) {
  const format = {
    Type: "NumberFormat",
    U: doc.newString(d.unit),
    C: 1,
    D: { mm: 1, cm: 10, m: 100 }[d.unit],
  };
  object.put("Measure", {
    Type: "Measure",
    Subtype: "RL",
    R: doc.newString(scaleLabel(d.scale)),
    X: [{ ...format, C: (d.scale * d.userUnit * 25.4) / 72 / unitMM[d.unit] }],
    D: [format],
    A: [{ ...format, U: doc.newString(d.unit + "²") }],
  });
}

export function writeDimension(
  doc: mupdf.PDFDocument,
  page: mupdf.PDFPage,
  a: mupdf.PDFAnnotation,
  d: Dimension,
) {
  if (!valid(d) || d.userUnit !== userUnit(page.getTransform()))
    throw new Error("Ungültige Bemassung.");
  const g = dimensionGeometry(d);
  if (
    !(g.mm > 0) ||
    g.rect.some((n) => !Number.isFinite(n) || Math.abs(n) > 100000)
  )
    throw new Error("Ungültige Messstrecke.");
  const object = a.getObject();
  a.setContents(g.text);
  a.setBorderWidth(0.8 / d.userUnit);
  a.setLineEndingStyles("Slash", "Slash");
  a.setLineCaption(true);
  a.setIntent("LineDimension");
  object.put("CP", "Top");
  // /L is the projected line. The original witness points may have different
  // distances to it, which a single standard /LL value cannot express.
  object.put("L", [g.from.x, g.from.y, g.to.x, g.to.y]);
  object.put("Rect", g.rect);
  object.put("PAEDimension", {
    V: d.axis || d.labelRow ? 2 : 1,
    ...(d.axis
      ? { Axis: [d.axis.x, d.axis.y].map((n) => doc.newString(String(n))) }
      : {}),
    ...(d.labelRow ? { LabelRow: d.labelRow } : {}),
    Points: [d.start.x, d.start.y, d.end.x, d.end.y].map((n) =>
      doc.newString(String(n)),
    ),
    Offset: doc.newString(String(d.offset)),
    Scale: doc.newString(String(d.scale)),
    Rotation: d.rotation,
    Direction: d.direction,
    Unit: d.unit,
    Swiss: d.swiss,
  });
  writeMeasure(doc, object, d);

  const { x, y } = g.tangent;
  const color = a.getColor();
  if (color.length !== 3 || !color.every((c) => c >= 0 && c <= 1))
    throw new Error("Ungültige Bemassungsfarbe.");
  const appearance = [
    "q",
    numbers(...color) + " RG",
    numbers(0.8 / d.userUnit) + " w",
    ...g.segments.map(([p, q]) => xy(p) + " m " + xy(q) + " l"),
    "S",
    "1 g",
    g.label.map((p, i) => xy(p) + (i ? " l" : " m")).join(" ") + " h f",
    numbers(...color) + " rg",
    "BT",
    "/F1 " + numbers(g.fontSize) + " Tf",
    numbers(x, y, -y, x) + " " + xy(g.origin) + " Tm",
    "(" + g.base + ") Tj",
    ...(g.raised < 0
      ? []
      : [
          "/F1 " + numbers(g.fontSize * 0.7) + " Tf",
          numbers(g.fontSize * 0.3) + " Ts",
          "(" + g.raised + ") Tj",
        ]),
    "ET",
    "Q",
  ];
  // A copied or imported annotation can share its old appearance with others.
  object.put("AP", doc.newDictionary());
  a.setAppearance(
    null,
    null,
    mupdf.Matrix.identity,
    g.rect,
    { Font: { F1: { Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" } } },
    appearance.join("\n"),
  );
  a.update();
}
