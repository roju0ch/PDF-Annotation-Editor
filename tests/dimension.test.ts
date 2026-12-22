import { readFileSync, writeFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { describe, expect, it } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import {
  calibrate,
  dimensionGeometry,
  dimensionLabel,
  dragDimension,
  placeLine,
  type Dimension,
} from "../src/core/annotations/dimension";
import { touchesAnnotation } from "../src/core/annotations/selection";
import {
  inverse,
  toScreen,
  toWorld,
  transform,
  zoomAt,
} from "../src/core/viewport";

const start = { x: 40, y: 250 };
const reference = { x: 240, y: 250 };
const scale = calibrate(start, reference, 5400, 1);
const measure: Dimension = {
  start,
  end: { x: 140, y: 250 },
  offset: 35,
  scale,
  userUnit: 1,
  rotation: 0,
  unit: "m",
  direction: "parallel",
  swiss: false,
};
const input = new Uint8Array(readFileSync("artifacts/fixture.pdf"));
function open(bytes = input) {
  const doc = new mupdf.PDFDocument(bytes);
  return { doc, editor: new AnnotationEditor(doc, bytes) };
}
function create(editor: AnnotationEditor, dimension = measure, page = 0) {
  return editor.apply({
    action: "create-dimension",
    page,
    color: "#c33030",
    dimension,
  })!;
}

describe("plan dimensions", () => {
  it("converts the reference in physical page points and rejects invalid scales", () => {
    expect(dimensionGeometry(measure).text).toBe("2.70 m");
    expect(calibrate(start, reference, 5400, 2)).toBeCloseTo(scale / 2);
    for (const length of [0, -1, Infinity, NaN])
      expect(() => calibrate(start, reference, length, 1)).toThrow();
    expect(() => calibrate(start, start, 5400, 1)).toThrow();
    expect(dimensionLabel(875, "m", true)).toBe("87⁵");
    expect(dimensionLabel(2705, "m", true)).toBe("2.70⁵");
    expect(dimensionLabel(1000, "m", true)).toBe("1.00");
    expect(dimensionLabel(875, "mm", false)).toBe("875 mm");
    expect(dimensionLabel(875, "cm", false)).toBe("87.5 cm");
  });

  it("projects both witness points to the requested axis and only hits visible geometry", () => {
    const d = { ...measure, end: { x: 140, y: 200 } };
    const h = placeLine({ ...d, direction: "horizontal" }, { x: 0, y: 300 });
    const g = dimensionGeometry(h);
    expect(g.from).toEqual({ x: 40, y: 300 });
    expect(g.to).toEqual({ x: 140, y: 300 });
    expect(g.text).toBe("2.70 m");
    expect(dimensionGeometry({ ...d, direction: "vertical" }).text).toBe(
      "1.35 m",
    );
    expect(dimensionGeometry(d).text).toBe("3.02 m");
    expect(
      dimensionGeometry(dragDimension(h, 0, { x: 20, y: 15 })).from.y,
    ).toBe(300);
    const { doc, editor } = open();
    try {
      const id = create(editor, h);
      const item = editor.list(0).find((a) => a.id === id)!;
      expect(touchesAnnotation(item, [85, 260, 95, 270])).toBe(false);
      expect(touchesAnnotation(item, [85, 305, 95, 309])).toBe(true);
      expect(touchesAnnotation(item, [138, 260, 141, 270])).toBe(true);
    } finally {
      doc.destroy();
    }
  });

  it("keeps two printable Line objects independent across save, reopen, edit, move, undo and delete", () => {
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
      create(editor, {
        ...measure,
        start: { x: 55, y: 165 },
        end: { x: 155 + 5 / 27, y: 165 },
        offset: -30,
        swiss: true,
      });
      editor.apply({ action: "set-scale", page: 0, scale: 50 });
      expect(editor.scale(1)).toBe(100);
      bytes = editor.export();
      expect(editor.printCopy()).toEqual(bytes);
      writeFileSync("artifacts/dimensions.pdf", bytes);
    } finally {
      doc.destroy();
    }
    const saved = open(bytes);
    try {
      const e = saved.editor;
      const p = saved.doc.findPage(0);
      const annots = p.get("Annots");
      expect(annots.length).toBe(4);
      expect(p.get("Contents").readStream().asString()).toEqual(original);
      for (const i of [0, 1])
        expect(annots.get(i).resolve().toString()).toBe(foreign[i]);
      const line = annots.get(2);
      expect(line.get("Subtype").asName()).toBe("Line");
      expect(line.get("IT").asName()).toBe("LineDimension");
      expect(line.get("Measure", "X", 0, "C").asNumber()).toBeCloseTo(0.027);
      expect(
        line.get("F").asNumber() & mupdf.PDFAnnotation.IS_PRINT,
      ).toBeTruthy();
      expect(line.get("AP", "N").readStream().asString()).toContain(
        "(2.70 m) Tj",
      );
      expect(e.scale(0)).toBe(50);
      const [one, two] = e.list(0).filter((a) => a.dimension);
      expect(one.editable && two.editable).toBe(true);
      expect(one.contents).toBe("2.70 m");
      expect(two.contents).toBe("2.70⁵");
      expect(annots.get(3, "AP", "N").readStream().asString()).toContain(
        "3 Ts\n(5) Tj",
      );
      const id = one.id;
      const first = () => e.list(0).find((a) => a.id === id)!;
      e.apply({
        action: "update",
        page: 0,
        id,
        patch: {
          dimension: dragDimension(one.dimension!, 2, { x: 10, y: -25 }),
        },
      });
      expect(first().contents).toBe("2.70 m");
      expect(first().dimension).toEqual({ ...one.dimension, offset: 10 });
      e.apply({
        action: "update",
        page: 0,
        id,
        patch: {
          dimension: dragDimension(first().dimension!, 1, { x: 20, y: 0 }),
        },
      });
      expect(first().contents).toBe("3.24 m");
      e.apply({ action: "undo" });
      expect(first().contents).toBe("2.70 m");
      e.apply({ action: "redo" });
      expect(first().contents).toBe("3.24 m");
      e.apply({ action: "move", page: 0, ids: [id], offset: { x: 8, y: 7 } });
      expect(first().dimension!.start).toEqual({ x: 48, y: 257 });
      expect(first().contents).toBe("3.24 m");
      expect(e.list(0).find((a) => a.id === two.id)).toEqual(two);
      e.apply({ action: "delete", page: 0, id });
      const final = open(e.export());
      try {
        expect(final.editor.list(0).filter((a) => a.dimension)).toEqual([two]);
        expect(final.doc.findPage(0).get("Annots").length).toBe(3);
      } finally {
        final.doc.destroy();
      }
      e.apply({ action: "undo" });
      expect(first().contents).toBe("3.24 m");
    } finally {
      saved.doc.destroy();
    }
  });

  it("uses the rotated CropBox at any zoom, then rotates and pastes as one native object", () => {
    const { doc, editor } = open();
    try {
      const page = doc.loadPage(1);
      const matrix = page.getTransform();
      page.destroy();
      const view = zoomAt({ x: 15, y: 30, scale: 1.2 }, { x: 57, y: 129 }, 2.5);
      const at = (x: number) =>
        transform(toWorld(toScreen({ x, y: 85 }, view), view), inverse(matrix));
      const scale = calibrate(at(30), at(230), 5400, 1);
      editor.apply({ action: "set-scale", page: 1, scale });
      const id = create(
        editor,
        {
          ...measure,
          rotation: 90,
          direction: "horizontal",
          start: at(30),
          end: at(130),
          scale,
        },
        1,
      );
      expect(editor.list(1)[0].contents).toBe("2.70 m");
      const [copy] = editor.apply({
        action: "paste",
        page: 0,
        clipboard: editor.copy(1, [id]),
        point: start,
      });
      expect(editor.list(0).find((a) => a.id === copy)?.contents).toBe(
        "2.70 m",
      );
      editor.apply({ action: "rotate-page", page: 1, degrees: 90 });
      editor.apply({
        action: "move",
        page: 1,
        ids: [id],
        offset: { x: 5, y: -7 },
      });
      const saved = open(editor.export());
      try {
        expect(saved.editor.scale(1)).toBeCloseTo(scale);
        expect(saved.editor.list(1)[0].contents).toBe("2.70 m");
        expect(saved.editor.list(1)[0].dimension!.rotation).toBe(90);
      } finally {
        saved.doc.destroy();
      }
    } finally {
      doc.destroy();
    }
  });

  it("retains the caption at a rounding boundary after reopening and changing only the offset", () => {
    const { doc, editor } = open();
    const scale = calibrate(start, reference, 5410, 1);
    try {
      editor.apply({ action: "set-scale", page: 0, scale });
      const id = create(editor, { ...measure, scale });
      const saved = open(editor.export());
      try {
        const get = () => saved.editor.list(0).find((a) => a.id === id)!;
        expect(get().contents).toBe("2.71 m");
        saved.editor.apply({
          action: "update",
          page: 0,
          id,
          patch: {
            dimension: dragDimension(get().dimension!, 2, { x: 0, y: 18 }),
          },
        });
        expect(get().contents).toBe("2.71 m");
        expect(saved.editor.scale(0)).toBe(scale);
        saved.editor.apply({
          action: "update",
          page: 0,
          id,
          patch: { dimension: { ...get().dimension!, swiss: true } },
        });
        expect(get().contents).toBe("2.70⁵");
      } finally {
        saved.doc.destroy();
      }
    } finally {
      doc.destroy();
    }
  });

  it("accounts for UserUnit in page scale, label, native measurement and clipboard", () => {
    const source = new mupdf.PDFDocument(input);
    source.findPage(0).put("UserUnit", 2);
    const buffer = source.saveToBuffer("");
    const bytes = new Uint8Array(buffer.asUint8Array());
    buffer.destroy();
    source.destroy();
    const { doc, editor } = open(bytes);
    try {
      const id = create(editor, { ...measure, userUnit: 2, scale: scale / 2 });
      expect(
        doc.findPage(0).get("Annots", 2, "Measure", "X", 0, "C").asNumber(),
      ).toBeCloseTo(0.027);
      const [copy] = editor.apply({
        action: "paste",
        page: 1,
        point: { x: 90, y: 100 },
        clipboard: editor.copy(0, [id]),
      });
      const saved = open(editor.export());
      try {
        expect(saved.editor.list(0).find((a) => a.id === id)?.contents).toBe(
          "2.70 m",
        );
        const pasted = saved.editor.list(1).find((a) => a.id === copy)!;
        expect(pasted.contents).toBe("2.70 m");
        expect(pasted.dimension?.userUnit).toBe(1);
        expect(pasted.dimension?.offset).toBe(70);
      } finally {
        saved.doc.destroy();
      }
    } finally {
      doc.destroy();
    }
  });

  it("rejects invalid geometry atomically and leaves unrelated lines alone", () => {
    const { doc, editor } = open();
    try {
      expect(() => create(editor, { ...measure, end: start })).toThrow();
      expect(() => create(editor, { ...measure, offset: NaN })).toThrow();
      expect(() =>
        editor.apply({ action: "set-scale", page: 0, scale: -1 }),
      ).toThrow();
      expect(editor.state().dirty).toBe(false);
      const id = create(editor);
      doc.beginOperation("simulate another viewer");
      doc.findPage(0).get("Annots", 2).delete("PAEDimension");
      doc.endOperation();
      expect(editor.list(0).find((a) => a.id === id)?.editable).toBe(false);
      expect(() => editor.apply({ action: "delete", page: 0, id })).toThrow();
    } finally {
      doc.destroy();
    }
  });
});
