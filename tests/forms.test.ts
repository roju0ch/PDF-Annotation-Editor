import { writeFileSync, readFileSync } from "node:fs";
import * as m from "mupdf";
import { it, expect } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import { orderForm } from "./formFixture";

function setup(rotation: 0 | 90 = 0) {
  const original = orderForm(rotation),
    doc = new m.PDFDocument(original),
    editor = new AnnotationEditor(doc, original);
  const widgets = () =>
    editor.state().form!.widgets[doc.findPage(0).asIndirect()];
  const set = (index: number, value: string, session?: number) =>
    editor.apply({
      action: "set-field",
      widget: widgets()[index].id,
      page: 0,
      value,
      session,
    });
  return { doc, editor, set, widgets };
}
it("updates AcroForm values, export states, choices, linked appearances and print bytes", () => {
  const { doc, editor, set, widgets } = setup();
  try {
    expect(widgets().map((w) => w.kind)).toEqual([
      "text",
      "text",
      "checkbox",
      "radiobutton",
      "radiobutton",
      "combobox",
      "listbox",
      "unsupported",
      "unsupported",
    ]);
    set(0, "Müller");
    set(1, "Zürich\nÖl");
    set(2, "Ja");
    set(3, "Rot");
    set(4, "Blau");
    set(5, "b");
    set(6, "Stahl");
    editor.apply({
      action: "insert-pdf",
      at: 1,
      bytes: new Uint8Array(readFileSync("artifacts/fixture.pdf")),
      name: "Plan.pdf",
    });
    const bytes = editor.export();
    writeFileSync("artifacts/filled-order.pdf", bytes);
    for (const data of [bytes, editor.printCopy()]) {
      const d = new m.PDFDocument(data);
      try {
        const page = d.loadPage(0);
        expect(page.getAnnotations()[0].getContents()).toBe("Original");
        const ws = page.getWidgets();
        expect(ws.map((w) => w.getValue())).toEqual([
          "Müller",
          "Zürich\nÖl",
          "Ja",
          "Blau",
          "Blau",
          "b",
          "Stahl",
          "123",
          "",
        ]);
        expect(
          ws.slice(2, 5).map((w) => w.getObject().get("AS").asName()),
        ).toEqual(["Ja", "Off", "Blau"]);
        expect(ws[5].getObject().get("Parent", "I", 0).asNumber()).toBe(1);
        for (const [w, label] of [
          [ws[5], "Grösse B"],
          [ws[6], "Stahl"],
        ] as const) {
          expect(
            new TextDecoder("latin1").decode(
              w.getObject().get("AP", "N").readStream().asUint8Array(),
            ),
          ).toContain(label);
        }
        expect(ws[8].getObject().get("A", "JS").asString()).toBe(
          "/* never run */",
        );
        const last = d.loadPage(4);
        for (const w of [ws[0], last.getWidgets()[0]]) {
          expect(w.getValue()).toBe("Müller");
          const ap = w.getObject().get("AP", "N");
          expect(ap.isStream()).toBe(true);
          expect(
            new TextDecoder("latin1").decode(ap.readStream().asUint8Array()),
          ).toContain("Müller");
        }
        const lastId = last.getWidgets()[0].getObject().asIndirect();
        page.destroy();
        last.destroy();
        const reopened = new AnnotationEditor(d, data);
        reopened.apply({
          action: "set-field",
          page: 4,
          widget: lastId,
          value: "",
        });
        expect(reopened.state().dirty).toBe(true);
        const check = new m.PDFDocument(reopened.export());
        expect(
          check
            .getTrailer()
            .get("Root", "AcroForm", "Fields", 0, "V")
            .asString(),
        ).toBe("");
        check.destroy();
      } finally {
        d.destroy();
      }
    }
  } finally {
    doc.destroy();
  }
});
it("groups typing without crossing save points, validates and keeps redo", () => {
  const { doc, editor, set } = setup(90);
  try {
    set(0, "B", 1);
    set(0, "Bär", 1);
    const saved = editor.state().revision;
    editor.acknowledgeExport(saved);
    set(0, "Bären", 1);
    editor.apply({ action: "undo" });
    expect(editor.state().dirty).toBe(false);
    editor.apply({ action: "undo" });
    expect(editor.state().canUndo).toBe(false);
    for (const [i, v] of [
      [0, "zu lang für das Feld"],
      [0, "a\nb"],
      [5, "falsch"],
      [2, "Blau"],
      [7, "234"],
      [8, "a"],
    ] as const)
      expect(() => set(i, v)).toThrow();
    expect(editor.state().canRedo).toBe(true);
    editor.apply({ action: "redo" });
    editor.apply({ action: "redo" });
    const check = new m.PDFDocument(editor.export());
    expect(
      check.getTrailer().get("Root", "AcroForm", "Fields", 0, "V").asString(),
    ).toBe("Bären");
    check.destroy();
  } finally {
    doc.destroy();
  }
});
