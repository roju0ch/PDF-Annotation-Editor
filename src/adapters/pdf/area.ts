import * as mupdf from "mupdf";
import {
  areaGeometry,
  areaOpacity,
  maxAreaPoints,
  polygonError,
  type Area,
} from "../../core/annotations/area";
import { userUnit, validScale } from "../../core/annotations/dimension";
import type { Point } from "../../core/viewport";
import { decimal, numbers, writeMeasure, xy } from "./dimension";

function geometry(area: Area) {
  if (
    !validScale(area.scale) ||
    !(area.userUnit > 0) ||
    !Number.isInteger(area.rotation) ||
    area.rotation % 90 !== 0 ||
    polygonError(area.points)
  )
    return;
  const g = areaGeometry(area);
  if (
    g.squareMetres > 0 &&
    Number.isFinite(g.squareMetres) &&
    g.rect.every((n) => Math.abs(n) <= 100000)
  )
    return g;
}

const coords = (p: Point) => [p.x, p.y];

// Standard PDF fields use MuPDF's float32 numbers. Only accept our precise
// coordinates if they still describe the visible, possibly externally edited PDF.
function matches(array: mupdf.PDFObject, values: number[]) {
  return (
    array.isArray() &&
    array.length === values.length &&
    values.every((v, i) => {
      const n = array.get(i);
      return n.isNumber() && Math.abs(n.asNumber() - v) < 0.01;
    })
  );
}

export function readArea(
  a: mupdf.PDFAnnotation,
  pageUnit: number,
): Area | undefined {
  const object = a.getObject();
  const data = object.get("PAEArea");
  if (
    !data.isDictionary() ||
    data.get("V").asNumber() !== 1 ||
    object.get("IT").asName() !== "PolygonDimension" ||
    !object.get("AP", "N").isStream() ||
    !data.get("Rotation").isInteger() ||
    decimal(data.get("UserUnit")) !== pageUnit
  )
    return;
  const points = data.get("Points");
  if (
    !points.isArray() ||
    points.length < 6 ||
    points.length > maxAreaPoints * 2 ||
    points.length % 2 !== 0
  )
    return;
  const point = (arr: mupdf.PDFObject, i = 0) => ({
    x: decimal(arr.get(i)),
    y: decimal(arr.get(i + 1)),
  });
  const area: Area = {
    points: Array.from({ length: points.length / 2 }, (_, i) =>
      point(points, i * 2),
    ),
    rotation: data.get("Rotation").asNumber(),
    scale: decimal(data.get("Scale")),
    userUnit: pageUnit,
  };
  for (const [key, name] of [
    ["offset", "Offset"],
    ["label", "Label"],
  ] as const) {
    const field = data.get(name);
    if (field.isNull()) continue;
    if (!field.isArray() || field.length !== 2) return;
    area[key] = point(field);
  }
  const g = geometry(area);
  if (
    g &&
    a.getContents() === g.text &&
    matches(object.get("Vertices"), g.points.flatMap(coords)) &&
    matches(object.get("Rect"), g.rect)
  )
    return area;
}

export function writeArea(
  doc: mupdf.PDFDocument,
  page: mupdf.PDFPage,
  a: mupdf.PDFAnnotation,
  area: Area,
) {
  const g = geometry(area);
  if (!g || area.userUnit !== userUnit(page.getTransform()))
    throw new Error("Ungültige Fläche. Eckpunkte und Massstab prüfen.");
  const color = a.getColor();
  if (color.length !== 3 || !color.every((c) => c >= 0 && c <= 1))
    throw new Error("Ungültige Flächenfarbe.");
  const object = a.getObject();
  a.setContents(g.text);
  a.setBorderWidth(1 / area.userUnit);
  a.setInteriorColor(color);
  a.setIntent("PolygonDimension");
  object.put("Vertices", g.points.flatMap(coords));
  object.put("Rect", g.rect);
  const precise = (n: number) => doc.newString(String(n));
  object.put("PAEArea", {
    V: 1,
    Points: area.points.flatMap(coords).map(precise),
    Scale: precise(area.scale),
    UserUnit: precise(area.userUnit),
    Rotation: area.rotation,
    ...(area.label && { Label: coords(area.label).map(precise) }),
    ...(area.offset && { Offset: coords(area.offset).map(precise) }),
  });
  writeMeasure(doc, object, {
    unit: "m",
    scale: area.scale,
    userUnit: area.userUnit,
  });

  // Only the fill is translucent. The outline and caption remain opaque,
  // including on dark plans and when printing with annotations enabled.
  const path = (points: Point[]) =>
    points.map((p, i) => xy(p) + (i ? " l" : " m")).join(" ") + " h";
  const { x, y } = g.tangent;
  const appearance = [
    "q",
    numbers(...color) + " RG",
    numbers(1 / area.userUnit) + " w 1 j",
    "q /Fill gs",
    numbers(...color) + " rg",
    path(g.points) + " B",
    "Q",
    "1 g",
    path(g.label) + " f",
    "0.12 g BT",
    "/F1 " + numbers(g.fontSize) + " Tf",
    numbers(x, y, -y, x) + " " + xy(g.origin) + " Tm",
    "(" + g.text.replace("²", "\\262") + ") Tj",
    "ET Q",
  ];
  object.put("AP", doc.newDictionary());
  a.setAppearance(
    null,
    null,
    mupdf.Matrix.identity,
    g.rect,
    {
      ExtGState: { Fill: { Type: "ExtGState", ca: areaOpacity } },
      Font: {
        F1: {
          Type: "Font",
          Subtype: "Type1",
          BaseFont: "Helvetica-Bold",
          Encoding: "WinAnsiEncoding",
        },
      },
    },
    appearance.join("\n"),
  );
  a.update();
}
