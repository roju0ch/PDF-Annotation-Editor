import * as m from "mupdf";
import { expect, it, vi } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import { PageText } from "../src/adapters/pdf/text";
import { ocrFixture } from "./ocrFixture";

const command = {
  action: "ocr" as const,
  page: 0,
  words: [
    { text: "Prüfbericht", rect: [52, 134, 180, 154] as m.Rect },
    { text: "Straße", rect: [188, 134, 270, 154] as m.Rect },
  ],
};

function read(doc: m.PDFDocument, index = 0) {
  const page = doc.loadPage(index);
  const list = page.toDisplayList(false);
  const contents = new PageText(list);
  const pix = page.toPixmap(m.Matrix.identity, m.ColorSpace.DeviceRGB);
  try {
    return {
      text: contents.searchText(),
      word: contents.select({ mode: "word", at: [93, 145] }),
      pixels: Buffer.from(pix.getPixels()),
    };
  } finally {
    pix.destroy();
    contents.destroy();
    list.destroy();
    page.destroy();
  }
}

it("preserves original streams, shared resources, rotation, pixels and editable comments through replay", () => {
  const bytes = ocrFixture(),
    doc = new m.PDFDocument(bytes);
  try {
    const editor = new AnnotationEditor(doc, bytes);
    const original = read(doc);
    const streams = doc.findPage(0).get("Contents");
    const resources = doc.findPage(1).get("Resources").resolve().toString();
    expect(original.text).toBe("");
    const scan = editor.ocrImage(1);
    expect(scan.width * scan.height).toBeLessThan(4_010_000);
    expect(scan.pixels.byteLength).toBe(scan.width * scan.height);
    expect(editor.state().dirty).toBe(false);
    editor.apply(command);
    expect(editor.state().dirty).toBe(true);
    const revision = editor.state().revision;
    expect(editor.state().textRevision).toBe(revision);
    expect(read(doc).word.text).toBe("Prüfbericht");
    editor.apply({ action: "undo" });
    expect(read(doc).text).toBe("");
    expect(editor.state().textRevision).toBe(0);
    expect(editor.state().dirty).toBe(false);
    editor.apply({ action: "redo" });
    expect(editor.state().textRevision).toBe(revision);
    const saved = editor.export();
    expect(saved.subarray(0, bytes.length)).toEqual(new Uint8Array(bytes));
    const copy = new m.PDFDocument(saved);
    try {
      const result = read(copy);
      expect(result.text).toBe("Prüfbericht Straße");
      expect(result.word.text).toBe("Prüfbericht");
      expect(result.word.quads[0][0]).toBeCloseTo(52);
      expect(result.word.quads[0][5]).toBeCloseTo(154);
      expect(original.pixels.equals(result.pixels)).toBe(true);
      const first = copy.findPage(0);
      expect(first.get("Rotate").asNumber()).toBe(90);
      expect(first.get("Contents").length).toBe(streams.length + 1);
      streams.forEach((stream, i) => {
        expect(first.get("Contents", Number(i) + 1).asIndirect()).toBe(
          stream.asIndirect(),
        );
      });
      expect(copy.findPage(1).get("Resources").resolve().toString()).toBe(
        resources,
      );
      expect(first.get("Resources", "Font", "OCR", "BaseFont").asName()).toBe(
        "Courier",
      );
      expect(
        first.get("Resources", "Font", "OCR1", "ToUnicode").isStream(),
      ).toBe(true);
      const reopened = new AnnotationEditor(copy, saved);
      expect(() => reopened.ocrImage(0)).toThrow(/bereits Text/);
      expect(() => reopened.apply(command)).toThrow(/bereits Text/);
      expect(reopened.state().dirty).toBe(false);
      const [comment] = reopened.list(0);
      expect(comment).toMatchObject({ editable: true, contents: "Kommentar" });
      reopened.apply({
        action: "update",
        page: 0,
        id: comment.id,
        patch: { contents: "Neu" },
      });
      expect(reopened.list(0)[0].contents).toBe("Neu");
      expect(read(copy).text).toBe(result.text);
    } finally {
      copy.destroy();
    }
  } finally {
    doc.destroy();
  }
});

it("checks copy and edit rights independently of printing on render and commit", () => {
  const bytes = ocrFixture(),
    doc = new m.PDFDocument(bytes);
  try {
    const editor = new AnnotationEditor(doc, bytes);
    const permission = vi.spyOn(doc, "hasPermission");
    for (const denied of ["copy", "edit"]) {
      permission.mockImplementation((right) => right !== denied);
      expect(editor.state().canPrint).toBe(true);
      expect(() => editor.ocrImage(0)).toThrow(/Kopieren und Bearbeiten/);
      expect(() => editor.apply(command)).toThrow(/Kopieren und Bearbeiten/);
      expect(editor.state().dirty).toBe(false);
    }
    permission.mockImplementation((right) => right !== "print");
    expect(editor.state().canPrint).toBe(false);
    expect(editor.state().ocrReadOnly).toBeNull();
    expect(editor.ocrImage(0).width).toBeGreaterThan(0);
    editor.apply(command);
    expect(read(doc).text).toBe("Prüfbericht Straße");
  } finally {
    doc.destroy();
  }
});

it("leaves the document and redo history intact on invalid OCR data or a failed stream write", () => {
  const bytes = ocrFixture(),
    doc = new m.PDFDocument(bytes);
  try {
    const editor = new AnnotationEditor(doc, bytes);
    editor.apply({ action: "rotate-page", page: 1, degrees: 90 });
    editor.apply({ action: "undo" });
    const state = editor.state();
    for (const rect of [
      [1, NaN, 2, 3],
      [0, 30, 42, 10],
      [0, 0, 1000, 200],
    ] as m.Rect[]) {
      expect(() =>
        editor.apply({ ...command, words: [{ text: "Test", rect }] }),
      ).toThrow();
    }
    vi.spyOn(doc, "addStream").mockImplementationOnce(() => {
      throw new Error("stream failure");
    });
    expect(() => editor.apply(command)).toThrow("stream failure");
    expect(editor.state()).toEqual(state);
    expect(read(doc).text).toBe("");
    editor.apply({ action: "redo" });
    expect(doc.findPage(1).get("Rotate").asNumber()).toBe(90);
    editor.apply(command);
    expect(read(doc).word.text).toBe("Prüfbericht");
  } finally {
    doc.destroy();
  }
});

it("skips native text on a mixed page, and pages without a scan", () => {
  const source = new m.PDFDocument(ocrFixture());
  try {
    source
      .findPage(0)
      .get("Contents")
      .push(source.addStream("BT /OCR 14 Tf 100 250 Td (Seite 1) Tj ET", {}));
    source.insertPage(
      -1,
      source.addPage([0, 0, 500, 500], 0, {}, "20 20 300 300 re S"),
    );
    const buffer = source.saveToBuffer("");
    const bytes = new Uint8Array(buffer.asUint8Array());
    buffer.destroy();
    const doc = new m.PDFDocument(bytes);
    try {
      const editor = new AnnotationEditor(doc, bytes);
      expect(() => editor.ocrImage(0)).toThrow(/bereits Text/);
      expect(() => editor.apply(command)).toThrow(/bereits Text/);
      expect(() => editor.ocrImage(2)).toThrow(/kein Bild/);
      expect(editor.state()).toMatchObject({ dirty: false, canUndo: false });
    } finally {
      doc.destroy();
    }
  } finally {
    source.destroy();
  }
});
