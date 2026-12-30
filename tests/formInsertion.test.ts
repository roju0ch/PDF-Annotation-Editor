import { writeFileSync } from "node:fs";
import * as m from "mupdf";
import { expect, it } from "vitest";
import type { PageCommand } from "../src/core/annotations/model";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import { withContentCredentials } from "./contentCredentials";

function sample(kind: "attachment" | "form" | "empty" | "signed" | "xfa") {
  const doc = new m.PDFDocument();
  const font = doc.addSimpleFont(new m.Font("Helvetica"));
  const labels = kind === "attachment" ? ["A", "B"] : ["1", "2", "3"];
  const resources = { Font: { Helv: font } };
  for (const label of labels)
    doc.insertPage(
      -1,
      doc.addPage(
        [0, 0, 300, 400],
        0,
        resources,
        `BT /Helv 14 Tf 20 350 Td (${label}) Tj ET`,
      ),
    );
  if (kind !== "attachment") {
    const fields = doc.newArray();
    const form = doc.addObject({
      Fields: fields,
      DR: resources,
      DA: doc.newString("/Helv 12 Tf 0 g"),
    });
    doc.getTrailer().get("Root").put("AcroForm", form);
    if (kind === "signed")
      fields.push(doc.addObject({ FT: "Sig", T: doc.newString("Signatur") }));
    if (kind === "xfa") form.put("XFA", doc.addStream("<xfa/>", {}));
    if (kind === "form") {
      const field = doc.addObject({
        FT: "Tx",
        T: doc.newString("Bestellung"),
        V: doc.newString("Holz"),
        Kids: [],
      });
      fields.push(field);
      const ap = doc.addStream("BT /Helv 12 Tf 2 4 Td (Holz) Tj ET", {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 130, 20],
        Resources: resources,
      });
      for (const i of [0, 2]) {
        const page = doc.findPage(i);
        const widget = doc.addObject({
          Type: "Annot",
          Subtype: "Widget",
          Rect: [50, 280, 180, 300],
          F: 4,
          P: page,
          Parent: field,
          AP: { N: ap },
        });
        field.get("Kids").push(widget);
        page.put("Annots", [widget]);
      }
      const page = doc.loadPage(2);
      const note = page.createAnnotation("Text");
      note.setRect([200, 200, 220, 220]);
      note.setContents("Kommentar");
      note.update();
      page.destroy();
      doc
        .findPage(0)
        .get("Annots")
        .push(
          doc.addObject({
            Subtype: "Link",
            Rect: [0, 0, 40, 40],
            Dest: [doc.findPage(2), "Fit"],
          }),
        );
    }
  }
  const buffer = doc.saveToBuffer("");
  try {
    return new Uint8Array(buffer.asUint8Array());
  } finally {
    buffer.destroy();
    doc.destroy();
  }
}

for (const kind of ["form", "empty"] as const)
  it.each([1, 3])(
    `inserts before or after shifted pages in a ${kind} without replacing the field tree at %i`,
    (at) => {
      const bytes = sample(kind),
        doc = new m.PDFDocument(bytes),
        editor = new AnnotationEditor(doc, bytes);
      const insert = {
        action: "insert-pdf" as const,
        at,
        name: "Liste.pdf",
        bytes: sample("attachment"),
      };
      try {
        expect(editor.state().insertReadOnly).toBeNull();
        const blocked: PageCommand[] = [
          { action: "rotate-page", page: 0, degrees: 90 },
          { action: "delete-pages", indices: [0] },
          { action: "reorder-pages", order: [2, 0, 1] },
        ];
        for (const command of blocked) {
          expect(() => editor.apply(command)).toThrow("Formular");
        }
        editor.apply(insert);
        editor.apply({ action: "undo" });
        const state = editor.state();
        expect(state.dirty).toBe(false);
        expect(doc.countPages()).toBe(3);
        expect(() =>
          editor.apply({ ...insert, bytes: sample("form") }),
        ).toThrow("gleichnamige");
        expect(editor.state()).toEqual(state);
        editor.apply({ action: "redo" });
        const result = editor.export();
        const saved = new m.PDFDocument(result);
        try {
          const labels = ["1", "2", "3"];
          labels.splice(at, 0, "A", "B");
          const fields = saved.getTrailer().get("Root", "AcroForm", "Fields");
          expect(fields.length).toBe(kind === "form" ? 1 : 0);
          for (const [i, label] of labels.entries()) {
            const page = saved.loadPage(i);
            try {
              expect(
                page.getObject().get("Contents").readStream().asString(),
              ).toContain(`(${label})`);
              const widgets = page.getWidgets();
              if (kind === "form" && (label === "1" || label === "3")) {
                expect(widgets).toHaveLength(1);
                const [w] = widgets,
                  obj = w.getObject();
                expect(w.getName()).toBe("Bestellung");
                expect(w.getValue()).toBe("Holz");
                expect(w.isReadOnly()).toBe(false);
                expect(obj.get("P").asIndirect()).toBe(
                  saved.findPage(i).asIndirect(),
                );
                expect(obj.get("Parent").asIndirect()).toBe(
                  fields.get(0).asIndirect(),
                );
                expect(obj.get("AP", "N").readStream().asString()).toContain(
                  "(Holz)",
                );
                if (label === "3")
                  expect(page.getAnnotations()[0].getContents()).toBe(
                    "Kommentar",
                  );
              } else expect(widgets).toHaveLength(0);
            } finally {
              page.destroy();
            }
          }
          if (kind === "form") {
            writeFileSync(`artifacts/form-insert-${at}.pdf`, result);
            expect(
              saved.findPage(0).get("Annots", 1, "Dest", 0).asIndirect(),
            ).toBe(saved.findPage(labels.indexOf("3")).asIndirect());
            const page = saved.loadPage(labels.indexOf("3"));
            expect(page.getWidgets()[0].setTextValue("Blech")).toBeTruthy();
            expect(fields.get(0, "V").asString()).toBe("Blech");
            page.destroy();
          }
        } finally {
          saved.destroy();
        }
      } finally {
        doc.destroy();
      }
    },
  );
it.each([1, 3])(
  "imports pages with Content Credentials at %i and keeps the original form catalog",
  (at) => {
    const original = withContentCredentials(sample("form"), "target");
    const doc = new m.PDFDocument(original);
    const editor = new AnnotationEditor(doc, original);
    const bytes = withContentCredentials(
      sample("attachment"),
      "source",
      (source) => {
        if (at === 1) source.getTrailer().get("Root").delete("Names");
      },
    );
    try {
      editor.apply({ action: "insert-pdf", at, bytes, name: "Liste.pdf" });
      editor.apply({ action: "undo" });
      expect(doc.countPages()).toBe(3);
      editor.apply({ action: "redo" });
      const saved = new m.PDFDocument(editor.export());
      try {
        expect(saved.countPages()).toBe(5);
        expect(
          saved.findPage(at).get("Contents").readStream().asString(),
        ).toContain("(A)");
        const catalog = saved.getTrailer().get("Root");
        const spec = catalog.get("AF", 0);
        expect(catalog.get("AF").length).toBe(1);
        expect(spec.get("EF", "F").readStream().asString()).toBe("target");
        const names = catalog.get("Names", "EmbeddedFiles", "Names");
        expect(names.length).toBe(2);
        expect(names.get(1).asIndirect()).toBe(spec.asIndirect());
        expect(catalog.get("AcroForm", "Fields", 0, "V").asString()).toBe(
          "Holz",
        );
      } finally {
        saved.destroy();
      }
    } finally {
      doc.destroy();
    }
  },
);

it("does not attach source credentials to a form without a manifest", () => {
  const original = sample("form");
  const doc = new m.PDFDocument(original);
  try {
    const editor = new AnnotationEditor(doc, original);
    editor.apply({
      action: "insert-pdf",
      at: 3,
      name: "Liste.pdf",
      bytes: withContentCredentials(sample("attachment"), "source"),
    });
    const saved = new m.PDFDocument(editor.export());
    try {
      expect(saved.countPages()).toBe(5);
      const root = saved.getTrailer().get("Root");
      expect(root.get("AF").isNull()).toBe(true);
      expect(root.get("Names", "EmbeddedFiles").isNull()).toBe(true);
    } finally {
      saved.destroy();
    }
  } finally {
    doc.destroy();
  }
});

it.each([
  "ordinary",
  "wrong MIME type",
  "missing stream",
  "malformed name dictionary",
  "second AF entry",
  "second named file",
  "different named file",
  "nested tree",
  "second stream",
  "extra name tree",
])(
  "rejects %s even with a Content Credentials filename and retains redo",
  (kind) => {
    const original = sample("form");
    const doc = new m.PDFDocument(original);
    const editor = new AnnotationEditor(doc, original);
    const bytes = withContentCredentials(
      sample("attachment"),
      "source",
      (source, spec) => {
        const root = source.getTrailer().get("Root");
        const tree = root.get("Names", "EmbeddedFiles");
        const other = source.addObject({
          Type: "Filespec",
          F: source.newString("extra.txt"),
          EF: {
            F: source.addStream("more", {
              Type: "EmbeddedFile",
              Subtype: "text/plain",
            }),
          },
        });
        switch (kind) {
          case "ordinary":
            spec.put("AFRelationship", "Data");
            break;
          case "wrong MIME type":
            spec.get("EF", "F").put("Subtype", "text/plain");
            break;
          case "missing stream":
            spec.delete("EF");
            break;
          case "malformed name dictionary":
            root.put("Names", source.newString("invalid"));
            break;
          case "second AF entry":
            root.get("AF").push(other);
            break;
          case "second named file":
            tree.get("Names").push(source.newString("extra.txt"));
            tree.get("Names").push(other);
            break;
          case "different named file":
            tree.get("Names").put(1, other);
            break;
          case "nested tree":
            tree.put("Kids", [
              { Names: [source.newString("extra.txt"), other] },
            ]);
            break;
          case "second stream":
            spec.get("EF").put("UF", source.addStream("other", {}));
            break;
          case "extra name tree":
            root.get("Names").put("JavaScript", { Names: [] });
            break;
        }
      },
    );
    try {
      const cmd = { action: "insert-pdf" as const, at: 1, name: "Liste.pdf" };
      editor.apply({ ...cmd, bytes: sample("attachment") });
      editor.apply({ action: "undo" });
      const before = editor.state();
      expect(() => editor.apply({ ...cmd, bytes })).toThrow(
        /Dateianhängen|Dokumentverzeichnisse/,
      );
      expect(editor.state()).toEqual(before);
      expect(doc.countPages()).toBe(3);
      editor.apply({ action: "redo" });
      expect(doc.countPages()).toBe(5);
    } finally {
      doc.destroy();
    }
  },
);

it.each(["signed", "xfa"] as const)("keeps %s targets protected", (kind) => {
  const bytes = sample(kind),
    doc = new m.PDFDocument(bytes);
  try {
    const editor = new AnnotationEditor(doc, bytes);
    expect(editor.state().insertReadOnly).toBeTruthy();
    expect(() =>
      editor.apply({
        action: "insert-pdf",
        at: 1,
        name: "A.pdf",
        bytes: sample("attachment"),
      }),
    ).toThrow();
    expect(editor.state().dirty).toBe(false);
  } finally {
    doc.destroy();
  }
});
