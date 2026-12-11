import { readFileSync, writeFileSync } from "node:fs";
import * as mupdf from "mupdf";
import { describe, expect, it } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import { pageInfos } from "../src/adapters/pdf/pages";
import { TileRasterizer } from "../src/adapters/pdf/raster";
import { rectCorners } from "../src/core/annotations/image";
import { inverse, transform } from "../src/core/viewport";

const input = () => new Uint8Array(readFileSync("artifacts/fixture.pdf"));
function setup() {
  const bytes = input(),
    doc = new mupdf.PDFDocument(bytes);
  return { doc, editor: new AnnotationEditor(doc, bytes) };
}
function create(
  editor: AnnotationEditor,
  doc: mupdf.PDFDocument,
  contents: string,
  page = 0,
  x = 30,
  y = 80,
  fontSize = 14,
) {
  const p = doc.loadPage(page);
  const anchor = transform({ x, y }, inverse(p.getTransform()));
  p.destroy();
  return editor.apply({
    action: "create",
    page,
    kind: "FreeText",
    rect: [anchor.x, anchor.y, anchor.x + 0.01, anchor.y + 0.01],
    anchor,
    autoSize: true,
    contents,
    color: "#123456",
    backgroundColor: "#fff0a0",
    width: 1,
    fontSize,
  })!;
}
function appearance(doc: mupdf.PDFDocument, page: number, id: number) {
  const p = doc.loadPage(page);
  const a = p.getAnnotations().find((a) => a.getObject().asIndirect() === id)!;
  const list = a.toDisplayList(),
    text = list.toStructuredText("preserve-ligatures");
  try {
    const quads: number[][] = [];
    text.walk({
      onChar(c, _origin, _font, _size, quad) {
        if (c.trim()) quads.push(quad);
      },
    });
    return {
      text: text.asText(),
      rect: a.getRect(),
      quads,
      object: a.getObject().resolve().toString(),
    };
  } finally {
    text.destroy();
    list.destroy();
    p.destroy();
  }
}

describe("native automatically sized FreeText", () => {
  it.each(
    [0, 1].flatMap((page) => [6, 18, 48, 96].map((size) => ({ page, size }))),
  )(
    "contains actual ascender/descender quads at $size pt on page $page",
    ({ page, size }) => {
      const { doc, editor } = setup();
      try {
        const id = create(editor, doc, "Ägyp\nÖü", page, 10, 20, size);
        const ap = appearance(doc, page, id);
        expect(ap.text.replace(/\s/g, "")).toBe("ÄgypÖü");
        for (const q of ap.quads) {
          const xs = q.filter((_, i) => i % 2 === 0),
            ys = q.filter((_, i) => i % 2 === 1);
          expect(Math.min(...xs)).toBeGreaterThanOrEqual(ap.rect[0] + 2);
          expect(Math.max(...xs)).toBeLessThanOrEqual(ap.rect[2] - 2);
          expect(Math.min(...ys)).toBeGreaterThanOrEqual(ap.rect[1] + 2);
          expect(Math.max(...ys)).toBeLessThanOrEqual(ap.rect[3] - 2);
        }
      } finally {
        doc.destroy();
      }
    },
  );
  it("persists original multiline text, native background and padded non-clipped appearance", () => {
    const { doc, editor } = setup();
    try {
      const contents = "Erste Zeile äöü\n\nDritte Zeile\nLetzte Zeile gyp";
      const id = create(editor, doc, contents);
      const item = editor.list(0).find((a) => a.id === id)!;
      expect(item).toMatchObject({
        type: "FreeText",
        contents,
        color: "#123456",
        backgroundColor: "#fff0a0",
        autoSize: true,
        fontSize: 14,
      });
      const bytes = editor.export();
      writeFileSync("artifacts/free-text-native.pdf", bytes);
      const reopened = new mupdf.PDFDocument(bytes);
      try {
        const copy = new AnnotationEditor(reopened, bytes)
          .list(0)
          .find((a) => a.id === id)!;
        expect(copy).toEqual(item);
        const ap = appearance(reopened, 0, id);
        expect(ap.text.replace(/\s/g, "")).toBe(contents.replace(/\s/g, ""));
        expect(ap.quads.length).toBeGreaterThan(20);
        for (const q of ap.quads) {
          const xs = q.filter((_, i) => i % 2 === 0),
            ys = q.filter((_, i) => i % 2 === 1);
          expect(Math.min(...xs)).toBeGreaterThanOrEqual(ap.rect[0] + 2);
          expect(Math.max(...xs)).toBeLessThanOrEqual(ap.rect[2] - 2);
          expect(Math.min(...ys)).toBeGreaterThanOrEqual(ap.rect[1]);
          expect(Math.max(...ys)).toBeLessThanOrEqual(ap.rect[3]);
        }
        expect(ap.object).toContain("/Subtype/FreeText");
        expect(ap.object).toContain("/PDFAnnotationEditorAutoSize 1");
      } finally {
        reopened.destroy();
      }
    } finally {
      doc.destroy();
    }
  });

  it("uses real font advances instead of a fixed size and wraps long unbroken words", () => {
    const { doc, editor } = setup();
    try {
      const narrow = create(editor, doc, "iii"),
        wide = create(editor, doc, "WWW", 0, 30, 120);
      const nr = editor.list(0).find((a) => a.id === narrow)!.rect,
        wr = editor.list(0).find((a) => a.id === wide)!.rect;
      expect(wr[2] - wr[0]).toBeGreaterThan(nr[2] - nr[0] + 15);
      const contents = "W".repeat(75),
        id = create(editor, doc, contents, 0, 20, 160);
      const ap = appearance(doc, 0, id);
      expect(ap.text.replace(/\s/g, "")).toBe(contents);
      const yPositions = new Set(ap.quads.map((q) => Math.round(q[1])));
      expect(yPositions.size).toBeGreaterThan(2);
      expect(ap.rect[2]).toBeLessThanOrEqual(298);
    } finally {
      doc.destroy();
    }
  });

  it.each([0, 1])(
    "keeps an edge placement inside cropped/rotated page %i and text upright",
    (page) => {
      const { doc, editor } = setup();
      try {
        const p = doc.loadPage(page),
          bounds = p.getBounds();
        p.destroy();
        const id = create(
          editor,
          doc,
          "Links\nRechts",
          page,
          bounds[2] - 1,
          bounds[3] - 1,
          18,
        );
        const ap = appearance(doc, page, id);
        expect(ap.rect[0]).toBeGreaterThanOrEqual(bounds[0]);
        expect(ap.rect[1]).toBeGreaterThanOrEqual(bounds[1]);
        expect(ap.rect[2]).toBeLessThanOrEqual(bounds[2]);
        expect(ap.rect[3]).toBeLessThanOrEqual(bounds[3]);
        const firstLine = ap.quads.slice(0, 5);
        expect(firstLine[0][0]).toBeLessThan(firstLine[4][0]);
        expect(firstLine[0][1]).toBeCloseTo(firstLine[4][1], 2);
        expect(ap.text.replace(/\s/g, "")).toBe("LinksRechts");
      } finally {
        doc.destroy();
      }
    },
  );

  it("resizes own annotations after reopen and preserves their appearance on move/paste/undo", () => {
    const { doc, editor } = setup();
    try {
      const id = create(editor, doc, "Kurz"),
        initial = editor.list(0).find((a) => a.id === id)!;
      const contents = "LangeZeile".repeat(12) + "\nWeitere Zeile";
      editor.apply({
        action: "update",
        page: 0,
        id,
        patch: { contents, fontSize: 16, backgroundColor: null },
      });
      const item = editor.list(0).find((a) => a.id === id)!;
      expect(item.rect[3] - item.rect[1]).toBeGreaterThan(
        initial.rect[3] - initial.rect[1],
      );
      expect(item.backgroundColor).toBeNull();
      editor.apply({
        action: "move",
        page: 0,
        ids: [id],
        offset: { x: 1, y: 2 },
      });
      expect(appearance(doc, 0, id).text.replace(/\s/g, "")).toBe(
        contents.replace(/\s/g, ""),
      );
      const copied = editor.copy(0, [id]);
      const p = doc.loadPage(1),
        anchor = transform({ x: 30, y: 50 }, inverse(p.getTransform()));
      p.destroy();
      const pasted = editor.apply({
        action: "paste",
        page: 1,
        point: anchor,
        clipboard: copied,
      })[0];
      expect(appearance(doc, 1, pasted).text.replace(/\s/g, "")).toBe(
        contents.replace(/\s/g, ""),
      );
      editor.apply({ action: "undo" });
      editor.apply({ action: "redo" });
      const bytes = editor.export(),
        reopened = new mupdf.PDFDocument(bytes);
      try {
        const e = new AnnotationEditor(reopened, bytes);
        e.apply({
          action: "update",
          page: 0,
          id,
          patch: { contents: "Wieder kurz", backgroundColor: "#abcdef" },
        });
        expect(e.list(0).find((a) => a.id === id)!.backgroundColor).toBe(
          "#abcdef",
        );
        expect(appearance(reopened, 0, id).text.replace(/\s/g, "")).toBe(
          "Wiederkurz",
        );
      } finally {
        reopened.destroy();
      }
    } finally {
      doc.destroy();
    }
  });

  it("does not resize foreign FreeText on text/font/background edits", () => {
    const { doc, editor } = setup();
    try {
      const id = editor.apply({
        action: "create",
        page: 0,
        kind: "FreeText",
        rect: [20, 60, 200, 120],
        contents: "Fremdes Textfeld",
        color: "#000000",
        width: 1,
        fontSize: 14,
      })!;
      const before = editor.list(0).find((a) => a.id === id)!;
      expect(before.autoSize).toBe(false);
      editor.apply({
        action: "update",
        page: 0,
        id,
        patch: {
          contents: "Geändert",
          fontSize: 24,
          backgroundColor: "#ddeeff",
        },
      });
      const after = editor.list(0).find((a) => a.id === id)!;
      expect(after.rect).toEqual(before.rect);
      expect(after.backgroundColor).toBe("#ddeeff");
    } finally {
      doc.destroy();
    }
  });

  it("uses native fallback metrics for CJK and rejects unavailable glyphs or overflow atomically", () => {
    const { doc, editor } = setup();
    try {
      const id = create(editor, doc, "中文\nDeutsch äöü");
      expect(appearance(doc, 0, id).text.replace(/\s/g, "")).toBe(
        "中文Deutschäöü",
      );
      const before = editor.list(0),
        state = editor.state();
      for (const text of [
        " \n ",
        "Unbekannt 😀",
        "A\0B",
        "A\ud800B",
        "W".repeat(10000),
      ]) {
        expect(() => create(editor, doc, text)).toThrow();
        expect(editor.list(0)).toEqual(before);
        expect(editor.state()).toEqual(state);
      }
    } finally {
      doc.destroy();
    }
  });
});

function expectFullText(
  doc: mupdf.PDFDocument,
  page: number,
  id: number,
  contents: string,
) {
  const ap = appearance(doc, page, id);
  expect(ap.text.replace(/\s/g, "")).toBe(contents.replace(/\s/g, ""));
  for (const quad of ap.quads) {
    for (let i = 0; i < 8; i++) {
      const axis = i % 2;
      expect(quad[i]).toBeGreaterThanOrEqual(ap.rect[axis] - 0.01);
      expect(quad[i]).toBeLessThanOrEqual(ap.rect[axis + 2] + 0.01);
    }
  }
  return ap.rect;
}

describe("native FreeText corner resizing", () => {
  it.each([0, 1])(
    "keeps each opposite corner fixed and previews the committed pixels on page %i",
    (page) => {
      const { doc, editor } = setup();
      const raster = new TileRasterizer(doc);
      const contents = "Grösse ändern\n\n中文 gyp";
      try {
        const id = create(editor, doc, contents, page, 90, 100);
        const field = () => editor.list(page).find((a) => a.id === id)!;
        const before = field();
        for (const corner of [0, 1, 2, 3]) {
          const drag = {
            corner,
            offset: {
              x: corner === 1 || corner === 2 ? 14 : -14,
              y: corner < 2 ? -27 : 27,
            },
          };
          const history = editor.state();
          const request = {
            type: "preview-free-text" as const,
            page,
            annotationId: id,
            drag,
            scale: 1,
            clip: [0, 0, 400, 500] as mupdf.Rect,
            revision: history.revision,
          };
          const frame = raster.previewFreeText(request)!;
          expect(editor.state()).toEqual(history);
          expect(field()).toEqual(before);
          editor.apply({ action: "resize-free-text", page, id, drag });
          const actual = field(),
            opposite = (corner + 2) % 4;
          expect(rectCorners(actual.rect)[opposite]).toEqual(
            rectCorners(before.rect)[opposite],
          );
          expect(actual.rect).toEqual(frame.rect);
          expect(actual.rect[2] - actual.rect[0]).toBeCloseTo(
            before.rect[2] - before.rect[0] + 14,
          );
          expect(actual.rect[3] - actual.rect[1]).toBeCloseTo(
            before.rect[3] - before.rect[1] + 27,
          );
          expectFullText(doc, page, id, contents);
          raster.invalidateAnnotations();
          const info = pageInfos(doc)[page];
          const tile = {
            page,
            scale: 1,
            x: frame.box[0],
            y: frame.box[1],
            width: frame.width,
            height: frame.height,
          };
          const clean = raster.render(info, tile, {
            split: true,
            overview: true,
          }).pixels;
          const native = raster.composite(info, tile, clean).pixels;
          expect(
            Buffer.from(native.buffer).equals(Buffer.from(frame.pixels.buffer)),
          ).toBe(true);
          editor.apply({ action: "undo" });
          expect(field()).toEqual(before);
        }
      } finally {
        raster.clear();
        doc.destroy();
      }
    },
  );

  it("uses the page unit for measuring a narrow text field", () => {
    const seed = new mupdf.PDFDocument(input());
    seed.findPage(0).put("UserUnit", 2);
    const file = seed.saveToBuffer("compress=yes");
    const bytes = new Uint8Array(file.asUint8Array());
    file.destroy();
    seed.destroy();
    const doc = new mupdf.PDFDocument(bytes),
      editor = new AnnotationEditor(doc, bytes);
    try {
      const contents = "WWW iii gyp\n\nW";
      const id = create(editor, doc, contents);
      editor.apply({
        action: "resize-free-text",
        page: 0,
        id,
        drag: { corner: 1, offset: { x: -240, y: 0 } },
      });
      expectFullText(doc, 0, id, contents);
    } finally {
      doc.destroy();
    }
  });

  it("keeps the writing direction after rotating the page and pasting on another page", () => {
    const { doc, editor } = setup();
    const contents = "Seitwärts\n中文 gyp";
    try {
      const id = create(editor, doc, contents, 0, 80, 100, 18);
      for (let rotation = 0; rotation < 4; rotation++) {
        editor.apply({ action: "rotate-page", page: 0, degrees: 90 });
        const field = () => editor.list(0).find((a) => a.id === id)!;
        const fixed = rectCorners(field().rect)[2];
        editor.apply({
          action: "resize-free-text",
          page: 0,
          id,
          drag: { corner: 0, offset: { x: -7, y: -11 } },
        });
        expect(rectCorners(field().rect)[2]).toEqual(fixed);
        expectFullText(doc, 0, id, contents);
      }
      const copy = editor.copy(0, [id]);
      const at = transform(
        { x: 40, y: 70 },
        inverse(pageInfos(doc)[1].pdfToPage),
      );
      const [id2] = editor.apply({
        action: "paste",
        page: 1,
        point: at,
        clipboard: copy,
      });
      const copied = editor.list(1).find((a) => a.id === id2)!;
      expect(copied.preferredHeight).toBe(
        editor.list(0).find((a) => a.id === id)!.preferredHeight,
      );
      expectFullText(doc, 1, id2, contents);
    } finally {
      doc.destroy();
    }
  });

  it("resizes imported plain text while preserving its border, alignment, metadata and undo history", () => {
    const inputDoc = new mupdf.PDFDocument(input());
    const sourcePage = inputDoc.loadPage(0);
    const original = sourcePage.createAnnotation("FreeText");
    const contents = "Externes Textfeld";
    original.setDefaultAppearance("TiRo", 16, [0.2, 0, 0]);
    original.setAuthor("Beispiel");
    original.setContents(contents);
    original.setBorderWidth(3);
    original.setBorderStyle("Dashed");
    original.setBorderDashPattern([2, 3]);
    original.setQuadding(2);
    original.setOpacity(0.65);
    original.setRect([45, 90, 240, 170]);
    original.update();
    const file = inputDoc.saveToBuffer("compress=yes");
    const bytes = new Uint8Array(file.asUint8Array());
    file.destroy();
    sourcePage.destroy();
    inputDoc.destroy();
    const doc = new mupdf.PDFDocument(bytes),
      editor = new AnnotationEditor(doc, bytes);
    try {
      const item = editor.list(0).find((a) => a.type === "FreeText")!;
      expect(item.autoSize).toBe(false);
      editor.apply({
        action: "resize-free-text",
        page: 0,
        id: item.id,
        drag: { corner: 1, offset: { x: -30, y: -15 } },
      });
      const rect = expectFullText(doc, 0, item.id, contents);
      expect(rect[0]).toBeCloseTo(45, 3);
      expect(rect[1]).toBeCloseTo(90, 3);
      expect(rect[2]).toBeCloseTo(210, 3);
      expect(rect[3]).toBeCloseTo(185, 3);
      const page = doc.loadPage(0),
        a = page.getAnnotations().find((a) => a.getType() === "FreeText")!;
      expect(a.getAuthor()).toBe("Beispiel");
      expect(a.getDefaultAppearance().font).toBe("TiRo");
      expect(a.getBorderWidth()).toBe(3);
      expect(a.getQuadding()).toBe(2);
      expect(a.getBorderDashPattern()).toEqual([2, 3]);
      expect(a.getOpacity()).toBeCloseTo(0.65);
      page.destroy();
      editor.apply({ action: "undo" });
      expect(editor.list(0).find((a) => a.id === item.id)).toEqual(item);
      const before = editor.state();
      expect(() =>
        editor.apply({
          action: "update",
          page: 0,
          id: item.id,
          patch: { contents: "😀", autoSize: true },
        }),
      ).toThrow();
      expect(editor.state()).toEqual(before);
      editor.apply({ action: "redo" });
      expectFullText(doc, 0, item.id, contents);
    } finally {
      doc.destroy();
    }
  });

  it("reflows at the page edge and remembers deliberate space through editing, reopen and redo", () => {
    const { doc, editor } = setup();
    try {
      const contents = "Eins zwei drei vier fünf sechs sieben acht neun.";
      const id = create(editor, doc, contents, 0, 25, 305, 12);
      const initial = appearance(doc, 0, id).rect;
      // Canonical PDF corner 1 is the visible bottom right on this page.
      editor.apply({
        action: "resize-free-text",
        page: 0,
        id,
        drag: { corner: 1, offset: { x: -1000, y: 0 } },
      });
      const narrow = expectFullText(doc, 0, id, contents);
      expect(narrow[0]).toBeCloseTo(initial[0]);
      expect(narrow[1]).toBeCloseTo(initial[1]);
      expect(narrow[2]).toBeLessThan(initial[2] - 60);
      expect(narrow[3]).toBeGreaterThan(initial[3] + 20);
      expect(narrow[3]).toBeLessThanOrEqual(400);
      editor.apply({ action: "undo" });
      editor.apply({
        action: "resize-free-text",
        page: 0,
        id,
        drag: { corner: 1, offset: { x: -80, y: -28 } },
      });
      const chosen = appearance(doc, 0, id).rect;
      editor.apply({ action: "undo" });
      editor.apply({ action: "redo" });
      const bytes = editor.export(),
        reopened = new mupdf.PDFDocument(bytes);
      try {
        const editing = new AnnotationEditor(reopened, bytes);
        expectFullText(reopened, 0, id, contents);
        expect(appearance(reopened, 0, id).rect).toEqual(chosen);
        const long = "Text mit Umbrüchen ".repeat(9);
        editing.apply({
          action: "update",
          page: 0,
          id,
          patch: { contents: long },
        });
        const grown = expectFullText(reopened, 0, id, long);
        expect(grown[2] - grown[0]).toBeCloseTo(chosen[2] - chosen[0]);
        expect(grown[3] - grown[1]).toBeGreaterThan(chosen[3] - chosen[1]);
        editing.apply({
          action: "update",
          page: 0,
          id,
          patch: { contents: "Kurz" },
        });
        const short = expectFullText(reopened, 0, id, "Kurz");
        expect(short[3] - short[1]).toBeCloseTo(chosen[3] - chosen[1]);
      } finally {
        reopened.destroy();
      }
    } finally {
      doc.destroy();
    }
  });
});

describe("FreeText text and font fidelity", () => {
  it("renders composed and decomposed umlauts with the historical Helvetica pixels", () => {
    // Same synthetic PDF, point, 14 pt, fill and 2x RGB render as PR #32.
    const source = new mupdf.Image(
      readFileSync("docs/images/issue39-helvetica.png"),
    );
    const reference = source.toPixmap();
    try {
      for (const form of ["NFC", "NFD"] as const) {
        const { doc, editor } = setup();
        const contents = "Grösse ändern – Türöffnung".normalize(form);
        const id = create(editor, doc, contents, 0, 30, 82);
        const page = doc.loadPage(0),
          a = page
            .getAnnotations()
            .find((a) => a.getObject().asIndirect() === id)!;
        const pix = a.toPixmap(
          mupdf.Matrix.scale(2, 2),
          mupdf.ColorSpace.DeviceRGB,
          false,
        );
        try {
          expect([pix.getWidth(), pix.getHeight()]).toEqual([
            reference.getWidth(),
            reference.getHeight(),
          ]);
          expect(
            Buffer.from(pix.getPixels()).equals(
              Buffer.from(reference.getPixels()),
            ),
          ).toBe(true);
          expect(a.getContents()).toBe(contents);
          writeFileSync(
            "artifacts/issue39-helvetica-" + form + ".pdf",
            editor.export(),
          );
        } finally {
          pix.destroy();
          page.destroy();
          doc.destroy();
        }
      }
    } finally {
      reference.destroy();
      source.destroy();
    }
  });
  const samples = [
    "ä ö ü Ä Ö Ü ß\nGrösse ändern – Türöffnung",
    "é è ê à â ç ô ï ë œ".normalize("NFD"),
    "Grösse ändern – Türöffnung".normalize("NFD"),
    "Ø ⌀ ± ² ³ ° ≥ ≤ × µ\n⌀ 20 mm; 12 m²; 3 m³; ≥ 90°; ± 5 mm",
    "« » – — • ’ … €\noffice ≥ 90°\n中文 ﬁ",
  ];
  it.each(samples)(
    "keeps original Contents and complete native glyphs for %j",
    (contents) => {
      const { doc, editor } = setup();
      try {
        const id = create(editor, doc, "Entwurf");
        editor.apply({ action: "update", page: 0, id, patch: { contents } });
        const canonical = (s: string) => s.normalize("NFC").replace(/\s/g, "");
        const check = (file: mupdf.PDFDocument, page: number, key: number) => {
          const ap = appearance(file, page, key);
          expect(canonical(ap.text)).toBe(canonical(contents));
          for (const q of ap.quads) {
            for (const [i, n] of q.entries()) {
              expect(n).toBeGreaterThanOrEqual(ap.rect[i % 2] - 0.01);
              expect(n).toBeLessThanOrEqual(ap.rect[(i % 2) + 2] + 0.01);
            }
          }
          const p = file.loadPage(page);
          try {
            expect(
              p
                .getAnnotations()
                .find((a) => a.getObject().asIndirect() === key)
                ?.getContents(),
            ).toBe(contents);
          } finally {
            p.destroy();
          }
        };
        editor.apply({
          action: "resize-free-text",
          page: 0,
          id,
          drag: { corner: 1, offset: { x: -30, y: -8 } },
        });
        editor.apply({ action: "undo" });
        editor.apply({ action: "redo" });
        const [copy] = editor.apply({
          action: "paste",
          page: 1,
          point: { x: 60, y: 80 },
          clipboard: editor.copy(0, [id]),
        });
        const prints = new mupdf.PDFDocument(editor.printCopy());
        const saved = new mupdf.PDFDocument(editor.export());
        try {
          check(saved, 0, id);
          check(saved, 1, copy);
          check(prints, 0, id);
        } finally {
          saved.destroy();
          prints.destroy();
        }
      } finally {
        doc.destroy();
      }
    },
  );
  it("reuses an embedded non-Helvetica font for fixed-field edits, preview, resize and reopening", () => {
    const seed = new mupdf.PDFDocument(input()),
      p = seed.loadPage(0),
      a = p.createAnnotation("FreeText");
    a.setRect([30, 60, 230, 130]);
    a.setDefaultAppearance("Original", 16, [0.1, 0.2, 0.3]);
    a.setContents("Plan");
    const font = new mupdf.Font("Times-BoldItalic");
    const codes = Array.from("Plan", (c) =>
      font.encodeCharacter(c).toString(16).padStart(4, "0"),
    ).join("");
    a.setAppearance(
      null,
      null,
      mupdf.Matrix.identity,
      [0, 0, 200, 70],
      { Font: { Original: seed.addFont(font) } },
      "BT /Original 16 Tf 4 48 Td <" + codes + "> Tj ET",
    );
    a.update();
    const buf = seed.saveToBuffer("compress=yes"),
      bytes = buf.asUint8Array().slice();
    buf.destroy();
    font.destroy();
    p.destroy();
    seed.destroy();
    const doc = new mupdf.PDFDocument(bytes),
      editor = new AnnotationEditor(doc, bytes),
      raster = new TileRasterizer(doc);
    const field = editor.list(0).find((a) => a.type === "FreeText")!;
    const style = (pdf: mupdf.PDFDocument) => {
      const page = pdf.loadPage(0),
        a = page.getAnnotations().find((a) => a.getType() === "FreeText")!;
      const list = a.toDisplayList(),
        t = list.toStructuredText({});
      const faces = new Set<string>();
      t.walk({
        onChar(c, _o, f) {
          if (c === "P")
            faces.add(f.getName() + " " + f.isBold() + " " + f.isItalic());
        },
      });
      t.destroy();
      list.destroy();
      page.destroy();
      return [...faces];
    };
    try {
      const original = style(doc);
      expect(original).toHaveLength(1);
      expect(original[0]).toMatch(/true true$/);
      editor.apply({
        action: "update",
        page: 0,
        id: field.id,
        patch: { contents: "Plan ⌀ 20 mm", fontSize: 18 },
      });
      expect(style(doc)).toEqual(original);
      expect(editor.list(0).find((a) => a.id === field.id)?.rect).toEqual(
        field.rect,
      );
      const drag = { corner: 1, offset: { x: -10, y: -20 } };
      const preview = raster.previewFreeText({
        type: "preview-free-text",
        page: 0,
        annotationId: field.id,
        drag,
        scale: 1,
        clip: [0, 0, 300, 400],
        revision: editor.state().revision,
      })!;
      editor.apply({ action: "resize-free-text", page: 0, id: field.id, drag });
      expect(editor.list(0).find((a) => a.id === field.id)?.rect).toEqual(
        preview.rect,
      );
      const output = new mupdf.PDFDocument(editor.export());
      try {
        expect(style(output)).toEqual(original);
        expectFullText(output, 0, field.id, "Plan ⌀ 20 mm");
      } finally {
        output.destroy();
      }
    } finally {
      raster.clear();
      doc.destroy();
    }
  });
  it("retains the actual foreign appearance font when the DA uses a resource alias", () => {
    const seed = new mupdf.PDFDocument(input()),
      page = seed.loadPage(0);
    const a = page.createAnnotation("FreeText");
    a.setRect([30, 50, 230, 100]);
    a.setContents("Courier Probe");
    a.setDefaultAppearance("Cour", 16, [0, 0, 0]);
    a.update();
    // A producer may use any resource name for a standard or embedded PDF font.
    a.getObject().put("DA", seed.newString("/F7 16 Tf 0 g"));
    const ap = a.getObject().get("AP", "N");
    const fonts = ap.get("Resources", "Font");
    fonts.put("F7", fonts.get("Cour"));
    const stream = ap.readStream();
    ap.writeStream(stream.asString().replace("/Cour ", "/F7 "));
    stream.destroy();
    const buf = seed.saveToBuffer("compress=yes");
    const bytes = buf.asUint8Array().slice();
    buf.destroy();
    page.destroy();
    seed.destroy();
    const doc = new mupdf.PDFDocument(bytes),
      editor = new AnnotationEditor(doc, bytes);
    const id = editor.list(0).find((a) => a.type === "FreeText")!.id;
    const family = () => {
      const p = doc.loadPage(0),
        a = p.getAnnotations().find((a) => a.getType() === "FreeText")!;
      const list = a.toDisplayList(),
        s = list.toStructuredText({});
      const names = new Set<string>();
      s.walk({
        onChar(_c, _o, font) {
          names.add(font.getName());
        },
      });
      s.destroy();
      list.destroy();
      p.destroy();
      return [...names];
    };
    try {
      expect(family()).toEqual(["Courier"]);
      editor.apply({
        action: "resize-free-text",
        page: 0,
        id,
        drag: { corner: 1, offset: { x: 10, y: -10 } },
      });
      expect(family()).toEqual(["Courier"]);
      editor.apply({
        action: "update",
        page: 0,
        id,
        patch: { contents: "Änderung", fontSize: 18 },
      });
      expect(family()).toEqual(["Courier"]);
    } finally {
      doc.destroy();
    }
  });
});
