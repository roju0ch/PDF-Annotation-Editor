import { readFileSync, writeFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { describe, expect, it } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import {
  areaGeometry,
  dragArea,
  insidePolygon,
  maxAreaPoints,
  polygonError,
  type Area,
} from "../src/core/annotations/area";
import { calibrate } from "../src/core/annotations/dimension";
import { touchesAnnotation } from "../src/core/annotations/selection";
import { inverse, transform } from "../src/core/viewport";

const points = (...pairs: number[][]) => pairs.map(([x, y]) => ({ x, y }));
const rectangle = points([40, 165], [256, 165], [256, 273], [40, 273]);
const room = points(
  [80, 25],
  [240, 25],
  [240, 105],
  [160, 105],
  [160, 145],
  [80, 145],
);
const scale = calibrate(rectangle[0], rectangle[1], 5400, 1);
const area: Area = { points: rectangle, scale, rotation: 0, userUnit: 1 };
const input = new Uint8Array(readFileSync("artifacts/fixture.pdf"));
function open(bytes = input) {
  const doc = new mupdf.PDFDocument(bytes);
  return { doc, editor: new AnnotationEditor(doc, bytes) };
}
function create(
  editor: AnnotationEditor,
  shape = area,
  page = 0,
  color = "#c33030",
) {
  return editor.apply({ action: "create-area", area: shape, page, color })!;
}

describe("area geometry", () => {
  it("squares the calibrated length factor and rounds only the final label", () => {
    for (const [shape, value, text] of [
      [rectangle, 14.58, "14.58 m²"],
      [room, 10, "10.00 m²"],
    ] as const) {
      for (const path of [shape, [...shape].reverse()]) {
        expect(polygonError(path)).toBeNull();
        const g = areaGeometry({ ...area, points: path });
        expect(g.squareMetres).toBeCloseTo(value, 12);
        expect(g.text).toBe(text);
        expect(insidePolygon(path, g.center)).toBe(true);
      }
    }
    const g = areaGeometry({ ...area, scale: scale * 1.001 });
    expect(g.squareMetres).toBeCloseTo(14.58 * 1.001 ** 2, 12);
    expect(g.text).toBe("14.61 m²");
    expect(areaGeometry({ ...area, userUnit: 2 }).text).toBe("58.32 m²");
  });

  it("keeps the automatic label inside a concave U and supports straight subdivisions", () => {
    const u = points(
      [0, 0],
      [80, 0],
      [80, 80],
      [55, 80],
      [55, 20],
      [40, 20],
      [40, 80],
      [0, 80],
    );
    const inserted = dragArea(
      { ...area, points: u },
      { kind: "insert", index: 7 },
      { x: 0, y: 0 },
    );
    expect(polygonError(inserted.points)).toBeNull();
    const g = areaGeometry(inserted);
    expect(insidePolygon(u, g.center)).toBe(true);
    expect(g.center.x).toBeLessThan(40);
  });

  it("rejects insufficient, repeated, collinear, backtracking, touching and crossing rings", () => {
    const [a, b, c, d] = rectangle;
    expect(polygonError([a, c, d, b])).toMatch(/kreuzen/);
    for (const bad of [
      [],
      [a, b],
      [a, b, a],
      [a, b, c, d, b],
      [a, b, c, d, a],
      points([0, 0], [1, 0], [2, 0]),
      points([40, 42], [50, 52], [60, 62.00000000000001]),
      points([0, 0], [2, 0], [1, 0], [2, 2], [0, 2]),
      points([0, 0], [4, 0], [4, 2], [2, 0], [0, 2]),
      points([0, 0], [4, 3], [0, 3], [5, 0]),
      [a, b, { x: NaN, y: 0 }],
      Array(maxAreaPoints + 1).fill(a),
    ])
      expect(polygonError(bad)).toBeTruthy();
  });
});

describe("native PDF area", () => {
  it("renders the fill and caption in view and print only with annotations enabled", () => {
    const { doc, editor } = open();
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      create(editor);
      bytes = editor.printCopy();
    } finally {
      doc.destroy();
    }
    const printed = new mupdf.PDFDocument(bytes);
    const page = printed.loadPage(0);
    try {
      for (const usage of ["View", "Print"]) {
        for (const extras of [false, true]) {
          const pix = page.toPixmap(
            mupdf.Matrix.identity,
            mupdf.ColorSpace.DeviceRGB,
            false,
            extras,
            usage,
          );
          try {
            const pixels = pix.getPixels();
            const index = (x: number, y: number) =>
              (y * pix.getWidth() + x) * 3;
            // Sample the translucent red fill on white, then the left half
            // of the caption, clear of the original black diagonal.
            const green = pixels[index(60, 180) + 1];
            expect(green).toBeGreaterThan(200);
            expect(green < 245).toBe(extras);
            let dark = 0;
            for (let x = 126; x < 148; x++)
              for (let y = 174; y < 188; y++)
                if (pixels[index(x, y)] < 140) dark++;
            expect(dark > 20).toBe(extras);
          } finally {
            pix.destroy();
          }
        }
      }
    } finally {
      page.destroy();
      printed.destroy();
    }
  });

  it("round-trips two independent, printable polygons without modifying the page, note or link", () => {
    const { doc, editor } = open();
    const page = doc.findPage(0);
    const original = page.get("Contents").readStream().asString();
    const foreign = [0, 1].map((i) =>
      page.get("Annots", i).resolve().toString(),
    );
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      editor.apply({ action: "set-scale", page: 0, scale });
      create(editor);
      create(editor, { ...area, points: room }, 0, "#1458a8");
      editor.apply({ action: "set-scale", page: 0, scale: 50 });
      bytes = editor.export();
      expect(editor.printCopy()).toEqual(bytes);
      writeFileSync("artifacts/areas.pdf", bytes);
    } finally {
      doc.destroy();
    }
    const saved = open(bytes);
    try {
      const e = saved.editor;
      const p = saved.doc.findPage(0);
      expect(p.get("Contents").readStream().asString()).toBe(original);
      const annots = p.get("Annots");
      expect(annots.length).toBe(4);
      for (const i of [0, 1])
        expect(annots.get(i).resolve().toString()).toBe(foreign[i]);
      const polygon = annots.get(2);
      expect(polygon.get("Subtype").asName()).toBe("Polygon");
      expect(polygon.get("IT").asName()).toBe("PolygonDimension");
      expect(
        polygon.get("F").asNumber() & mupdf.PDFAnnotation.IS_PRINT,
      ).toBeTruthy();
      expect(polygon.get("Vertices").length).toBe(8);
      expect(polygon.get("Measure", "X", 0, "C").asNumber()).toBeCloseTo(
        0.025,
        7,
      );
      expect(polygon.get("Measure", "A", 0, "U").asString()).toBe("m²");
      const ap = polygon.get("AP", "N");
      expect(ap.isStream()).toBe(true);
      expect(ap.readStream().asString()).toContain("14.58 m\\262");
      expect(
        ap.get("Resources", "ExtGState", "Fill", "ca").asNumber(),
      ).toBeCloseTo(0.14);
      expect(e.scale(0)).toBe(50);
      const [one, two] = e.list(0).filter((a) => a.area);
      expect(one.editable && two.editable).toBe(true);
      expect(one.area).toEqual(area);
      expect(two.contents).toBe("10.00 m²");
      expect(touchesAnnotation(two, [185, 115, 200, 130])).toBe(false);
      expect(touchesAnnotation(two, [100, 115, 120, 130])).toBe(true);
      expect(touchesAnnotation(two, [155, 110, 165, 140])).toBe(true);
      const id = one.id;
      const get = () => e.list(0).find((a) => a.id === id)!;
      const update = (area: Area) =>
        e.apply({ action: "update", page: 0, id, patch: { area } });
      update(
        dragArea(one.area!, { kind: "insert", index: 0 }, { x: 0, y: 40 }),
      );
      expect(get().contents).toBe("11.88 m²");
      update(
        dragArea(get().area!, { kind: "vertex", index: 1 }, { x: 0, y: 20 }),
      );
      expect(get().contents).toBe("10.53 m²");
      update({
        ...get().area!,
        points: get().area!.points.filter((_, i) => i !== 1),
      });
      expect(get().contents).toBe("14.58 m²");
      e.apply({ action: "undo" });
      expect(get().contents).toBe("10.53 m²");
      e.apply({ action: "redo" });
      expect(get().contents).toBe("14.58 m²");
      update(dragArea(get().area!, { kind: "label" }, { x: 0, y: 90 }));
      e.apply({
        action: "move",
        page: 0,
        ids: [id],
        offset: { x: -10, y: 15 },
      });
      expect(get().contents).toBe("14.58 m²");
      expect(touchesAnnotation(get(), [137, 323, 139, 325])).toBe(true);
      expect(touchesAnnotation(get(), [80, 306, 90, 310])).toBe(false);
      e.apply({ action: "delete", page: 0, id });
      expect(get()).toBeUndefined();
      e.apply({ action: "undo" });
      const again = open(e.export());
      try {
        const [moved, unchanged] = again.editor.list(0).filter((a) => a.area);
        expect(unchanged).toEqual(two);
        expect(moved.contents).toBe("14.58 m²");
        const g = areaGeometry(moved.area!);
        expect(g.center).toEqual({ x: 138, y: 324 });
        expect(g.points[0]).toEqual({ x: 30, y: 180 });
      } finally {
        again.doc.destroy();
      }
    } finally {
      saved.doc.destroy();
    }
  });

  it("remaps original points and the moved label through rotated CropBox, UserUnit and clipboard", () => {
    const source = new mupdf.PDFDocument(input);
    source.findPage(1).put("UserUnit", 2);
    const buffer = source.saveToBuffer("");
    const bytes = new Uint8Array(buffer.asUint8Array());
    buffer.destroy();
    source.destroy();
    const { doc, editor } = open(bytes);
    try {
      const page = doc.loadPage(1);
      const pdf = inverse(page.getTransform());
      page.destroy();
      const shape = {
        ...area,
        rotation: 90,
        userUnit: 2,
        points: rectangle.map((p) => transform(p, pdf)),
        label: transform({ x: 123, y: 203 }, pdf),
      };
      const id = create(editor, shape, 1);
      editor.apply({
        action: "move",
        page: 1,
        ids: [id],
        offset: { x: 6, y: 3 },
      });
      const [copy] = editor.apply({
        action: "paste",
        page: 0,
        point: { x: 12, y: 280 },
        clipboard: editor.copy(1, [id]),
      });
      const pasted = editor.list(0).find((a) => a.id === copy)!;
      const g = areaGeometry(pasted.area!);
      expect(pasted.contents).toBe("14.58 m²");
      expect(pasted.area).toMatchObject({ userUnit: 1, rotation: 0, scale });
      expect(g.points[0]).toEqual({ x: 13, y: 279 });
      expect(g.center).toEqual({ x: 96, y: 241 });
      editor.apply({ action: "undo" });
      expect(editor.list(0).some((a) => a.area)).toBe(false);
      editor.apply({ action: "redo" });
      editor.apply({ action: "rotate-page", page: 1, degrees: 90 });
      editor.apply({
        action: "update",
        page: 0,
        id: copy,
        patch: { color: "#225533" },
      });
      const saved = open(editor.export());
      try {
        const original = saved.editor.list(1)[0];
        expect(original.area).toEqual({ ...shape, offset: { x: 6, y: 3 } });
        expect(original.contents).toBe("14.58 m²");
        expect(original.editable).toBe(true);
        const changed = saved.editor.list(0).find((a) => a.area)!;
        expect(changed.area).toEqual(pasted.area);
        expect(changed.color).toBe("#225533");
      } finally {
        saved.doc.destroy();
      }
    } finally {
      doc.destroy();
    }
  });

  it("keeps the label stable at a rounding boundary across fractional moves, copies and export", () => {
    const { doc, editor } = open();
    try {
      const width = 158.3;
      const height = (100.05 * 160) / width;
      const shape = {
        ...area,
        points: points([0, 0], [width, 0], [width, height], [0, height]),
      };
      const id = create(editor, shape, 2);
      editor.apply({
        action: "move",
        page: 2,
        ids: [id],
        offset: { x: 1000.3, y: 1000.3 },
      });
      const [copy] = editor.apply({
        action: "paste",
        page: 0,
        point: { x: 80.1, y: 350.3 },
        clipboard: editor.copy(2, [id]),
      });
      const saved = open(editor.export());
      try {
        const moved = saved.editor.list(2)[0];
        const pasted = saved.editor.list(0).find((a) => a.id === copy)!;
        expect(moved.contents).toBe("10.01 m²");
        expect(pasted.contents).toBe(moved.contents);
        expect(pasted.area?.points).toEqual(shape.points);
      } finally {
        saved.doc.destroy();
      }
    } finally {
      doc.destroy();
    }
  });

  it("rejects bad edits atomically and protects foreign or inconsistent Polygon dictionaries", () => {
    const { doc, editor } = open();
    try {
      const [a, b, c, d] = rectangle;
      const crossed = { ...area, points: [a, c, d, b] };
      for (const invalid of [
        crossed,
        { ...area, scale: 0 },
        { ...area, userUnit: 2 },
        { ...area, label: { x: NaN, y: 15 } },
      ])
        expect(() => create(editor, invalid)).toThrow();
      expect(editor.state().dirty).toBe(false);
      const id = create(editor);
      const get = () => editor.list(0).find((a) => a.id === id)!;
      editor.apply({
        action: "move",
        page: 0,
        ids: [id],
        offset: { x: 0.1, y: 1.5 },
      });
      editor.apply({ action: "undo" });
      for (const patch of [
        { area: crossed },
        { area: { ...area, scale: 12 } },
        { contents: "0.00 m²" },
      ]) {
        expect(() =>
          editor.apply({ action: "update", id, page: 0, patch }),
        ).toThrow();
        expect(get().area).toEqual(area);
        expect(editor.state().canRedo).toBe(true);
      }
      editor.apply({ action: "redo" });
      expect(get().area?.offset).toEqual({ x: 0.1, y: 1.5 });
      const polygon = doc.findPage(0).get("Annots", 2);
      for (const tamper of [
        () => polygon.get("Vertices").put(0, 0),
        () => polygon.get("Rect").put(1, 10),
        () => polygon.get("PAEArea").put("V", 8),
        () => polygon.get("PAEArea", "Points").put(1, doc.newString("nan")),
        () => polygon.delete("PAEArea"),
      ]) {
        doc.beginOperation("third party polygon");
        tamper();
        doc.endOperation();
        expect(get().editable).toBe(false);
        expect(() => editor.apply({ action: "delete", page: 0, id })).toThrow();
        doc.undo();
        expect(get().editable).toBe(true);
      }
    } finally {
      doc.destroy();
    }
  });
});
