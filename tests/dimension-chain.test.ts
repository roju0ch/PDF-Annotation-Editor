import { readFileSync, writeFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { describe, expect, it } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import {
  calibrate,
  dimensionChain,
  dimensionGeometry,
  dragDimension,
  shift,
  type DimensionSettings,
} from "../src/core/annotations/dimension";
import {
  inverse,
  toScreen,
  toWorld,
  transform,
  zoomAt,
  type Point,
} from "../src/core/viewport";

const input = new Uint8Array(readFileSync("artifacts/fixture.pdf"));
function open(bytes = input) {
  const doc = new mupdf.PDFDocument(bytes);
  return { doc, editor: new AnnotationEditor(doc, bytes) };
}

const axis = { x: 0.8, y: 0.6 };
const normal = { x: -0.6, y: 0.8 };
function at(distance: number, offset = 0) {
  return shift(shift({ x: 62, y: 120 }, axis, distance), normal, offset);
}
const settings: DimensionSettings = {
  scale: calibrate(at(0), at(216), 5400, 1),
  userUnit: 1,
  rotation: 0,
  unit: "m",
  direction: "parallel",
  swiss: false,
};
const points = [at(48), at(120), at(0, 12), at(216, -15)];
const placement = at(100, 50);
const chain = {
  action: "create-dimension-chain" as const,
  page: 0,
  color: "#c33030",
  settings,
  points,
  placement,
};
const labels = ["1.20 m", "1.80 m", "2.40 m"];
function expectPoint(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 8);
  expect(actual.y).toBeCloseTo(expected.y, 8);
}

describe("dimension chains", () => {
  it("uses the first two picks as axis, sorts both sides and projects the original witnesses onto one line", () => {
    const parts = dimensionChain(points, settings, placement);
    const geometry = parts.map(dimensionGeometry);
    expect(geometry.map((g) => g.text)).toEqual(labels);
    expect(parts.map((d) => d.start)).toEqual([
      points[2],
      points[0],
      points[1],
    ]);
    expect(parts[2].end).toEqual(points[3]);
    const distances = [0, 48, 120, 216];
    for (const [i, g] of geometry.entries()) {
      expectPoint(g.from, at(distances[i], 50));
      expectPoint(g.to, at(distances[i + 1], 50));
      expect(g.mm).toBeCloseTo([1200, 1800, 2400][i], 8);
      // Neighbouring objects draw the same witness and slash at their joint.
      if (i) {
        for (const tip of [0, 1]) {
          expectPoint(g.segments[1][tip], geometry[i - 1].segments[3][tip]);
          expectPoint(g.segments[2][tip], geometry[i - 1].segments[4][tip]);
        }
      }
    }
    const reversed = dimensionChain(
      [points[1], points[0], ...points.slice(2)],
      settings,
      placement,
    );
    expect(reversed.map((d) => dimensionGeometry(d).text)).toEqual(
      [...labels].reverse(),
    );
    expectPoint(dimensionGeometry(reversed[0]).from, geometry[2].to);
  });

  it("rejects duplicate projections and keeps unrounded positions for very short intervals", () => {
    for (const picks of [[], [at(0)], [at(1), at(1)], [...points, at(48, 16)]])
      expect(dimensionChain(picks, settings)).toEqual([]);
    const h = { ...settings, direction: "horizontal" as const };
    const p = (x: number, y = 100) => ({ x, y });
    expect(dimensionChain([p(10), p(20), p(10, 80)], h)).toEqual([]);
    const short = dimensionChain([p(10), p(10.3), p(10.6), p(10.9)], h);
    expect(short.map((d) => d.labelRow ?? 0)).toEqual([0, 1, 2]);
    for (const g of short.map(dimensionGeometry)) {
      expect(g.mm).toBeCloseTo(7.5, 8);
      expect(g.text).toBe("0.01 m");
    }
  });

  it("keeps short captions clear of adjacent witnesses on either side of the line", () => {
    const h = { ...settings, direction: "horizontal" as const };
    for (const y of [40, 160]) {
      const picks = [40, 52, 64, 76, 88].map((x) => ({ x, y }));
      const parts = dimensionChain(picks, h, { x: 0, y: 100 });
      expect(parts.map((d) => d.labelRow ?? 0)).toEqual(
        y > 100 ? [-1, -2, -3, -1] : [0, 1, 2, 0],
      );
      for (const { label } of parts.map(dimensionGeometry)) {
        expect(label.every((p) => (y > 100 ? p.y < 100 : p.y > 100))).toBe(
          true,
        );
      }
    }
  });

  it.each(["horizontal", "vertical"] as const)(
    "uses the %s view axis on a zoomed and rotated CropBox with UserUnit 2",
    (direction) => {
      const source = new mupdf.PDFDocument(input);
      source.findPage(1).put("UserUnit", 2);
      const buffer = source.saveToBuffer("");
      const bytes = new Uint8Array(buffer.asUint8Array());
      buffer.destroy();
      source.destroy();
      const { doc, editor } = open(bytes);
      try {
        const page = doc.loadPage(1);
        const matrix = page.getTransform();
        page.destroy();
        const view = zoomAt(
          { x: 15, y: 30, scale: 1.2 },
          { x: 57, y: 129 },
          2.5,
        );
        function pick(distance: number, offset = 0) {
          const point =
            direction === "horizontal"
              ? { x: 80 + distance, y: 500 - offset }
              : { x: 80 + offset, y: 500 - distance };
          return transform(
            toWorld(toScreen(point, view), view),
            inverse(matrix),
          );
        }
        const scale = calibrate(pick(0), pick(216), 5400, 2);
        const command = {
          ...chain,
          page: 1,
          settings: {
            ...settings,
            rotation: 90,
            userUnit: 2,
            direction,
            scale,
          },
          points: [pick(120, 5), pick(48, 15), pick(216), pick(0)],
          placement: pick(100, 60),
        };
        editor.apply({ action: "set-scale", page: 1, scale });
        const ids = editor.apply(command);
        editor.apply({
          action: "move",
          page: 1,
          ids: [ids[1]],
          offset: { x: 3, y: 7 },
        });
        editor.apply({ action: "rotate-page", page: 1, degrees: 90 });
        const saved = open(editor.export());
        try {
          const items = saved.editor.list(1);
          expect(items.map((a) => a.contents)).toEqual(labels);
          expectPoint(dimensionGeometry(items[0].dimension!).from, pick(0, 60));
          expectPoint(
            items[1].dimension!.start,
            shift(pick(48, 15), { x: 3, y: 7 }),
          );
          expect(
            saved.doc
              .findPage(1)
              .get("Annots", 0, "Measure", "X", 0, "C")
              .asNumber(),
          ).toBeCloseTo(0.05);
        } finally {
          saved.doc.destroy();
        }
      } finally {
        doc.destroy();
      }
    },
  );

  it("rolls back an invalid later segment without losing a pending redo", () => {
    const { doc, editor } = open();
    try {
      editor.apply(chain);
      editor.apply({ action: "undo" });
      for (const invalid of [
        [at(0)],
        [...points, at(48, 3)],
        [...points, at(200000)],
      ]) {
        expect(() => editor.apply({ ...chain, points: invalid })).toThrow();
        expect(doc.findPage(0).get("Annots").length).toBe(2);
        expect(editor.state()).toMatchObject({ dirty: false, canRedo: true });
      }
      editor.apply({ action: "redo" });
      expect(
        editor
          .list(0)
          .filter((a) => a.dimension)
          .map((a) => a.contents),
      ).toEqual(labels);
    } finally {
      doc.destroy();
    }
  });

  it("preserves staggered labels on fixed axes and protects malformed projection data", () => {
    const { doc, editor } = open();
    try {
      editor.apply({
        ...chain,
        settings: { ...settings, direction: "horizontal" },
        points: [60, 80, 100, 120].map((x) => ({ x, y: 100 })),
      });
      const saved = open(editor.export());
      try {
        const parts = saved.editor.list(0).filter((a) => a.dimension);
        expect(parts.map((a) => a.dimension!.labelRow ?? 0)).toEqual([0, 1, 0]);
        expect(parts.every((a) => a.editable)).toBe(true);
        const height = (i: number) =>
          dimensionGeometry(parts[i].dimension!).origin.y;
        expect(height(1)).toBeCloseTo(height(0) + 12);
      } finally {
        saved.doc.destroy();
      }
      const [id] = editor.apply(chain);
      doc.beginOperation("simulate damaged axis");
      doc
        .findPage(0)
        .get("Annots", 5, "PAEDimension")
        .put("Axis", [doc.newString("2"), doc.newString("0")]);
      doc.endOperation();
      expect(editor.list(0).find((a) => a.id === id)?.editable).toBe(false);
    } finally {
      doc.destroy();
    }
  });

  it("creates one journal entry, exports three printable Lines and reopens them independently", () => {
    const { doc, editor } = open();
    const page = doc.findPage(0);
    const content = page.get("Contents").readStream().asString();
    const foreign = [0, 1].map((i) =>
      page.get("Annots", i).resolve().toString(),
    );
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      editor.apply({ action: "set-scale", page: 0, scale: settings.scale });
      const ids = editor.apply(chain);
      expect(new Set(ids).size).toBe(3);
      expect(page.get("Annots").length).toBe(5);
      editor.apply({ action: "undo" });
      expect(page.get("Annots").length).toBe(2);
      expect(editor.scale(0)).toBe(settings.scale);
      editor.apply({ action: "redo" });
      expect(
        editor
          .list(0)
          .filter((a) => a.dimension)
          .map((a) => a.id),
      ).toEqual(ids);
      editor.apply({ action: "set-scale", page: 0, scale: 20 });
      bytes = editor.export();
      expect(editor.printCopy()).toEqual(bytes);
      writeFileSync("artifacts/dimension-chain.pdf", bytes);
    } finally {
      doc.destroy();
    }
    const saved = open(bytes);
    try {
      const e = saved.editor;
      const page = saved.doc.findPage(0);
      const annots = page.get("Annots");
      expect(annots.length).toBe(5);
      expect(page.get("Contents").readStream().asString()).toBe(content);
      for (const i of [0, 1])
        expect(annots.get(i).resolve().toString()).toBe(foreign[i]);
      const list = () => e.list(0).filter((a) => a.dimension);
      const [first, middle, last] = list();
      expect(e.scale(0)).toBe(20);
      expect(list().map((a) => a.contents)).toEqual(labels);
      for (const [i, item] of list().entries()) {
        const a = annots.get(i + 2);
        expect(item.editable).toBe(true);
        expect(item.dimension?.scale).toBe(settings.scale);
        expect(a.get("Subtype").asName()).toBe("Line");
        expect(a.get("IT").asName()).toBe("LineDimension");
        expect(
          a.get("F").asNumber() & mupdf.PDFAnnotation.IS_PRINT,
        ).toBeTruthy();
        expect(a.get("Measure", "X", 0, "C").asNumber()).toBeCloseTo(0.025);
        expect(a.get("AP", "N").readStream().asString()).toContain(
          "(" + labels[i] + ") Tj",
        );
        if (i)
          for (const j of [0, 1])
            expect(a.get("L", j).asNumber()).toBe(
              annots.get(i + 1, "L", j + 2).asNumber(),
            );
      }
      const id = middle.id;
      e.apply({
        action: "update",
        page: 0,
        id,
        patch: {
          dimension: dragDimension(middle.dimension!, 0, { x: 5, y: 0 }),
        },
      });
      expect(list()[1].contents).toBe("1.70 m");
      expectPoint(dimensionGeometry(list()[1].dimension!).to, at(120, 50));
      e.apply({ action: "move", page: 0, ids: [id], offset: { x: 5, y: 10 } });
      expectPoint(
        list()[1].dimension!.start,
        shift(points[0], { x: 10, y: 10 }),
      );
      const [copy] = e.apply({
        action: "paste",
        page: 1,
        point: { x: 100, y: 100 },
        clipboard: e.copy(0, [id]),
      });
      expect(e.list(1)[0].id).toBe(copy);
      expect(e.list(1)[0].contents).toBe("1.70 m");
      expectPoint(e.list(1)[0].dimension!.axis!, normal);
      e.apply({ action: "delete", page: 0, id });
      expect(list()).toEqual([first, last]);
      e.apply({ action: "undo" });
      expect(list()[1].contents).toBe("1.70 m");
      e.apply({ action: "redo" });
      const final = open(e.export());
      try {
        expect(final.editor.list(0).filter((a) => a.dimension)).toEqual([
          first,
          last,
        ]);
        expect(final.editor.list(1)[0].contents).toBe("1.70 m");
      } finally {
        final.doc.destroy();
      }
    } finally {
      saved.doc.destroy();
    }
  });
});
