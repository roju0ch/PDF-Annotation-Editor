import { readFileSync, writeFileSync } from "node:fs";
import * as m from "mupdf";
import { expect, it } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import { PdfAccess, PdfChallenge } from "../src/adapters/pdf/access";
import { orderForm } from "./formFixture";
import { protectedPlan, protection } from "./protectionFixture";
function open(bytes: Uint8Array<ArrayBuffer>, password = "") {
  const doc = new m.PDFDocument(bytes);
  try {
    return {
      doc,
      editor: new AnnotationEditor(doc, bytes, new PdfAccess(doc, password)),
    };
  } catch (e) {
    doc.destroy();
    throw e;
  }
}
function mark(
  editor: AnnotationEditor,
  kind: "Text" | "FreeText" | "Ink" = "Text",
) {
  return editor.apply({
    action: "create",
    kind,
    page: 0,
    rect: [155, 202, 266, 232],
    contents: "Prüfung",
    color: "#ff0000",
    fontSize: 12,
    width: 4,
    ink: [
      [
        { x: 100, y: 130 },
        { x: 220, y: 130 },
      ],
    ],
  })!;
}
it.each(["", "reader-test"])(
  "preserves encryption, credentials, search text, annotations and permissions with user password '%s'",
  (password) => {
    const original = protectedPlan(32 | 16, password);
    const before = original.slice();
    if (password)
      for (const attempt of ["", "incorrect"])
        expect(() => open(original, attempt)).toThrow(PdfChallenge);
    const { doc, editor } = open(original, password);
    try {
      expect(editor.state()).toMatchObject({
        encrypted: true,
        canPrint: false,
        canExport: true,
        canCopy: true,
        localAnnotations: false,
      });
      expect(editor.state().insertReadOnly).toBeTruthy();
      expect(() =>
        editor.apply({ action: "rotate-page", page: 0, degrees: 90 }),
      ).toThrow();
      expect(() => editor.ocrImage(0)).toThrow();
      const id = mark(editor);
      mark(editor, "Ink");
      mark(editor, "FreeText");
      const result = editor.export();
      writeFileSync(
        `artifacts/protected-${password ? "password" : "no-password"}.pdf`,
        result,
      );
      if (password) expect(() => open(result)).toThrow(PdfChallenge);
      expect(original).toEqual(before);
      for (const pass of [password, "owner-test"]) {
        const saved = open(result, pass);
        try {
          const item = saved.editor.list(0).find((a) => a.id === id);
          expect(item).toMatchObject({ contents: "Prüfung", editable: true });
          const p = saved.doc.loadPage(0);
          expect(p.toStructuredText("").asText()).toContain("Plan");
          for (const a of p.getAnnotations())
            expect(a.getObject().get("AP", "N").isStream()).toBe(true);
          p.destroy();
          expect(saved.editor.state().canPrint).toBe(pass === "owner-test");
          saved.editor.apply({
            action: "update",
            page: 0,
            id,
            patch: { contents: "Zweite Änderung" },
          });
          const second = open(saved.editor.export(), password);
          expect(second.editor.list(0).find((a) => a.id === id)?.contents).toBe(
            "Zweite Änderung",
          );
          second.doc.destroy();
        } finally {
          saved.doc.destroy();
        }
      }
    } finally {
      doc.destroy();
    }
  },
);
it.each([0, 4, 4 | 2048])(
  "keeps marks local and enforces print rights %i on a rotated page",
  (permissions) => {
    const bytes = protectedPlan(permissions, "read", 90),
      original = bytes.slice();
    const { doc, editor } = open(bytes, "read");
    try {
      const foreign = editor.list(0)[0];
      expect(foreign.editable).toBe(false);
      expect(() =>
        editor.apply({ action: "delete", page: 0, id: foreign.id }),
      ).toThrow();
      expect(() => editor.copy(0, [foreign.id])).toThrow();
      const id = mark(editor);
      const ink = mark(editor, "Ink");
      editor.apply({
        action: "update",
        page: 0,
        id,
        patch: { contents: "Plan prüfen" },
      });
      editor.apply({
        action: "move",
        page: 0,
        ids: [id],
        offset: { x: 6, y: 10 },
      });
      editor.apply({ action: "delete", page: 0, id: ink });
      editor.apply({ action: "undo" });
      expect(editor.list(0).filter((a) => a.editable)).toHaveLength(2);
      const state = editor.state();
      expect(state).toMatchObject({
        dirty: true,
        canExport: false,
        canPrint: !!permissions,
        canRedo: true,
        canCopy: false,
      });
      expect(() => editor.export()).toThrow("Einbetten");
      if (!permissions) expect(() => editor.printCopy()).toThrow("Drucken");
      else {
        const result = editor.printCopy();
        const copy = new m.PDFDocument(result);
        writeFileSync(`artifacts/print-protected-${permissions}.pdf`, result);
        try {
          expect(copy.countPages()).toBe(1);
          const p = copy.loadPage(0);
          expect(p.getBounds()).toEqual([0, 0, 480, 360]);
          expect(p.getObject().get("Rotate").asNumber()).toBe(90);
          expect(p.getAnnotations()).toHaveLength(0);
          expect(
            p
              .getObject()
              .get("Resources", "XObject", "Sheet", "Width")
              .asNumber(),
          ).toBeLessThanOrEqual(permissions === 4 ? 750 : 1500);
          const pix = p.toPixmap(
            m.Matrix.identity,
            m.ColorSpace.DeviceRGB,
            false,
            true,
          );
          const rgb = (x: number, y: number) => [
            ...pix.getPixels().slice((480 * y + x) * 3, (480 * y + x) * 3 + 3),
          ];
          expect(rgb(80, 80)).toEqual([0, 0, 255]);
          expect(rgb(130, 150)).toEqual([255, 0, 0]);
          pix.destroy();
          p.destroy();
        } finally {
          copy.destroy();
        }
      }
      expect(editor.state()).toEqual(state);
      editor.apply({ action: "redo" });
      expect(editor.list(0).filter((a) => a.editable)).toHaveLength(1);
      expect(bytes).toEqual(original);
    } finally {
      doc.destroy();
    }
  },
);
it("checks source extraction and explicit consent before changing protection and replays imports", () => {
  const bytes = new Uint8Array(readFileSync("artifacts/fixture.pdf"));
  const { doc, editor } = open(bytes);
  try {
    const command = {
      action: "insert-pdf" as const,
      at: 1,
      bytes: protectedPlan(16, "source"),
      name: "Plan.pdf",
    };
    expect(() => editor.apply(command)).toThrow(PdfChallenge);
    expect(() => editor.apply(command, { password: "source" })).toThrow(
      "Zieldokument",
    );
    expect(() =>
      editor.apply(
        { ...command, bytes: protectedPlan(4) },
        { confirmed: true },
      ),
    ).toThrow("Entnahme");
    expect(editor.state().dirty).toBe(false);
    editor.apply(command, { password: "source", confirmed: true });
    editor.apply({ action: "undo" });
    editor.apply({ action: "redo" });
    const check = open(editor.export());
    expect(check.doc.countPages()).toBe(4);
    expect(check.editor.list(1)[0].contents).toBe("Original");
    check.doc.destroy();
  } finally {
    doc.destroy();
  }
});
it.each([256, 256 | 1024 | 32, 4095])(
  "combines allowed forms and assembly on encrypted targets %i",
  (permissions) => {
    const bytes = orderForm(0, protection(permissions, "forms"));
    const { doc, editor } = open(bytes, "forms");
    try {
      const widget = doc.findPage(0).get("Annots", 0).asIndirect();
      editor.apply({ action: "set-field", widget, page: 0, value: "Grüne" });
      if (permissions !== 256) {
        editor.apply(
          {
            action: "insert-pdf",
            at: 1,
            name: "Anhang.pdf",
            bytes: protectedPlan(16, "p"),
          },
          { password: "p", confirmed: true },
        );
        mark(editor);
      }
      const result = editor.export();
      const check = open(result, "forms");
      expect(check.doc.countPages()).toBe(permissions === 256 ? 2 : 3);
      expect(
        check.doc
          .getTrailer()
          .get("Root", "AcroForm", "Fields", 0, "V")
          .asString(),
      ).toBe("Grüne");
      check.doc.destroy();
      if (permissions === 256) {
        mark(editor);
        expect(() => editor.export()).toThrow();
        editor.apply({ action: "undo" });
        expect(editor.state().canExport).toBe(true);
      }
    } finally {
      doc.destroy();
    }
  },
);
it("owner access enables page operations and retains user restrictions after deletion", () => {
  const bytes = protectedPlan(0, "read");
  const { doc, editor } = open(bytes, "owner-test");
  try {
    expect(editor.state()).toMatchObject({
      canExport: true,
      canPrint: true,
      canCopy: true,
      ocrReadOnly: null,
      pageReadOnly: null,
    });
    editor.apply(
      {
        action: "insert-pdf",
        at: 1,
        name: "Anhang.pdf",
        bytes: protectedPlan(16),
      },
      { confirmed: true },
    );
    editor.apply({ action: "delete-pages", indices: [1] });
    const check = open(editor.export(), "read");
    expect(check.doc.countPages()).toBe(1);
    expect(check.editor.state()).toMatchObject({
      canPrint: false,
      canCopy: false,
      canExport: false,
    });
    check.doc.destroy();
  } finally {
    doc.destroy();
  }
});

it("rejects an unprotected or differently protected replacement before writing", () => {
  const source = protectedPlan(32, "read");
  const { editor, doc } = open(source, "read");
  const plain = new m.PDFDocument(readFileSync("artifacts/fixture.pdf"));
  const changed = new m.PDFDocument(protectedPlan(4095, "read"));
  try {
    expect(() => editor.access.reopen(plain)).toThrow("abgebrochen");
    expect(() => editor.access.reopen(changed)).toThrow("abgebrochen");
    expect(JSON.stringify(editor.state())).not.toContain('"read"');
  } finally {
    changed.destroy();
    plain.destroy();
    doc.destroy();
  }
});

it("prints interactive field values on a protected form without changing it", () => {
  const bytes = orderForm(0, protection(4 | 256, "forms"));
  const { editor, doc } = open(bytes, "forms");
  try {
    editor.apply({
      action: "set-field",
      page: 0,
      widget: doc.findPage(0).get("Annots", 0).asIndirect(),
      value: "Bürste",
    });
    mark(editor, "Ink");
    const data = editor.printCopy();
    writeFileSync("artifacts/printed-form.pdf", data);
    const check = new m.PDFDocument(data);
    try {
      const page = check.loadPage(0);
      expect(page.getWidgets()).toHaveLength(0);
      const pix = page.toPixmap(
        m.Matrix.identity,
        m.ColorSpace.DeviceRGB,
        false,
        true,
      );
      let dark = 0;
      for (let y = 77; y < 100; y++)
        for (let x = 20; x < 110; x++)
          if (pix.getPixels()[(y * pix.getWidth() + x) * 3] < 100) dark++;
      expect(dark).toBeGreaterThan(20);
      // The unedited Material list inherits /Opt and has no appearance.
      let selectedLabel = 0;
      const pixels = pix.getPixels();
      for (let y = 306; y < 360; y++)
        for (let x = 20; x < 80; x++)
          if (pixels[(y * pix.getWidth() + x) * 3] < 100) selectedLabel++;
      expect(selectedLabel).toBeGreaterThan(20);
      pix.destroy();
      page.destroy();
    } finally {
      check.destroy();
    }
    expect(editor.state().dirty).toBe(true);
    expect(() => editor.export()).toThrow("Einbetten");
  } finally {
    doc.destroy();
  }
});
