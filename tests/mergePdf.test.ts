import { readFileSync } from "node:fs";
import * as m from "mupdf";
import { it, expect } from "vitest";
import { AnnotationEditor } from "../src/adapters/pdf/annotations";
import { TileRasterizer } from "../src/adapters/pdf/raster";
import { pageInfos } from "../src/adapters/pdf/pages";
import { taggedPdf } from "./taggedPdf";

function change(
  input: Uint8Array<ArrayBuffer>,
  edit: (doc: m.PDFDocument, tree: m.PDFObject) => void,
) {
  const doc = new m.PDFDocument(input);
  try {
    edit(doc, doc.getTrailer().get("Root", "StructTreeRoot"));
    const b = doc.saveToBuffer("compress=yes");
    try {
      return new Uint8Array(b.asUint8Array());
    } finally {
      b.destroy();
    }
  } finally {
    doc.destroy();
  }
}

function insert(
  editor: AnnotationEditor,
  at: number,
  bytes: Uint8Array<ArrayBuffer>,
) {
  editor.apply({ action: "insert-pdf", at, name: "B.pdf", bytes });
}
function checkStructure(doc: m.PDFDocument, at: number) {
  const root = doc.getTrailer().get("Root");
  expect(root.get("MarkInfo", "Marked").asBoolean()).toBe(true);
  const tree = root.get("StructTreeRoot"),
    main = tree.get("K");
  const index = at === 0 ? 0 : at === 1 ? 2 : 3;
  const part = main.get("K", index);
  expect(part.get("S").asName()).toBe("Part");
  expect(part.get("P").asIndirect()).toBe(main.asIndirect());
  expect(part.get("Lang").asString()).toBe("de-CH");
  expect(tree.get("ParentTreeNextKey").asNumber()).toBe(6);
  const nums = tree.get("ParentTree", "Nums");
  expect(nums.length).toBe(12);
  for (const [i, key] of [0, 1].entries()) {
    const p = doc.findPage(at + i);
    expect(p.get("StructParents").asNumber()).toBe(3 + key);
    const paragraph = part.get("K", 2 * i);
    expect(paragraph.get("Pg").asIndirect()).toBe(p.asIndirect());
    expect(nums.get(7 + 2 * i, 0).asIndirect()).toBe(paragraph.asIndirect());
    expect(paragraph.get("K").asNumber()).toBe(0);
  }
  for (const [key, first, last] of [
    [2, at === 0 ? 2 : 0, at === 2 ? 1 : 3],
    [5, at, at + 1],
  ]) {
    const link = doc.findPage(first).get("Annots", 0);
    expect(link.get("StructParent").asNumber()).toBe(key);
    expect(link.get("Dest", 0).asIndirect()).toBe(
      doc.findPage(last).asIndirect(),
    );
    expect(nums.get(key * 2 + 1, "K", "Obj").asIndirect()).toBe(
      link.asIndirect(),
    );
  }
}

it.each([0, 1, 2])(
  "merges two structure trees at index %i and replays the insertion",
  (at) => {
    const bytes = taggedPdf("A"),
      doc = new m.PDFDocument(bytes);
    const editor = new AnnotationEditor(doc, bytes);
    try {
      const src = change(taggedPdf(), (d, tree) => {
        const nums = tree.get("ParentTree", "Nums");
        tree.put("ParentTree", {
          Kids: [d.addObject({ Limits: [0, 2], Nums: nums })],
        });
        tree.put("RoleMap", { Custom: "P" });
      });
      const before = editor.state();
      insert(editor, at, src);
      checkStructure(doc, at);
      editor.apply({ action: "undo" });
      expect(editor.state()).toEqual({ ...before, canRedo: true });
      expect(
        doc.getTrailer().get("Root", "StructTreeRoot", "ParentTree", "Nums")
          .length,
      ).toBe(6);
      editor.apply({ action: "redo" });
      const saved = new m.PDFDocument(editor.export());
      try {
        expect(saved.wasRepaired()).toBe(false);
        checkStructure(saved, at);
        expect(
          saved
            .getTrailer()
            .get("Root", "StructTreeRoot", "RoleMap", "Custom")
            .asName(),
        ).toBe("P");
      } finally {
        saved.destroy();
      }
    } finally {
      doc.destroy();
    }
  },
);

it("preserves binary IDs, resolves duplicate IDs and updates table header references", () => {
  const data = change(taggedPdf(), (d, t) => {
    const paragraph = t.get("K", "K", 0),
      id = d.newByteString([65, 0, 66]);
    paragraph.put("ID", id);
    t.put("IDTree", { Names: [id, paragraph] });
    t.get("K", "K", 2).put("A", { O: "Table", Headers: [id] });
  });
  const doc = new m.PDFDocument(data);
  try {
    const editor = new AnnotationEditor(doc, data);
    insert(editor, 2, data);
    const check = new m.PDFDocument(editor.export());
    try {
      const root = check.getTrailer().get("Root", "StructTreeRoot"),
        names = root.get("IDTree", "Names");
      expect(names.length).toBe(4);
      expect(names.get(0).asByteString()).toEqual(new Uint8Array([65, 0, 66]));
      const part = root.get("K", "K", 3);
      expect(names.get(3).asIndirect()).toBe(part.get("K", 0).asIndirect());
      expect(names.get(2).asByteString()).toEqual(
        part.get("K", 0, "ID").asByteString(),
      );
      expect(names.get(2).asByteString()).toEqual(
        part.get("K", 2, "A", "Headers", 0).asByteString(),
      );
    } finally {
      check.destroy();
    }
  } finally {
    doc.destroy();
  }
});

function pixel(raster: TileRasterizer, doc: m.PDFDocument, page: number) {
  const info = pageInfos(doc)[page];
  return [
    ...raster.render(
      info,
      { page, scale: 1, x: 100, y: 300, width: 1, height: 1 },
      { split: true },
    ).pixels,
  ];
}
const red = [255, 0, 0, 255],
  white = [255, 255, 255, 255];

it("keeps same-named layers independent in the live view, on redo and on disk", () => {
  const a = taggedPdf("A", "ON"),
    b = taggedPdf("B", "OFF"),
    doc = new m.PDFDocument(a);
  const editor = new AnnotationEditor(doc, a),
    raster = new TileRasterizer(doc);
  try {
    expect(pixel(raster, doc, 0)).toEqual(red);
    insert(editor, 1, b);
    raster.clear();
    expect(pixel(raster, doc, 0)).toEqual(red);
    expect(pixel(raster, doc, 1)).toEqual(white);
    editor.apply({ action: "undo" });
    raster.clear();
    expect(pixel(raster, doc, 1)).toEqual(red);
    editor.apply({ action: "redo" });
    raster.clear();
    expect(pixel(raster, doc, 1)).toEqual(white);
    const saved = new m.PDFDocument(editor.export());
    const view = new TileRasterizer(saved);
    try {
      checkStructure(saved, 1);
      const layers = saved.getTrailer().get("Root", "OCProperties");
      expect(saved.countLayers()).toBe(2);
      expect(saved.countLayerConfigs()).toBe(2);
      expect(layers.get("D", "Locked").length).toBe(2);
      expect(layers.get("D", "Order", 1, 0).asString()).toBe("B.pdf");
      for (const i of [0, 1]) {
        expect(layers.get("OCGs", i, "Name").asString()).toBe(
          i === 0 ? "Masse" : "Masse (2)",
        );
        expect(layers.get("OCGs", i).asIndirect()).toBe(
          saved.findPage(i).get("Resources", "Properties", "L").asIndirect(),
        );
      }
      expect(pixel(view, saved, 0)).toEqual(red);
      expect(pixel(view, saved, 1)).toEqual(white);
      for (const i of [0, 1])
        saved.setLayerVisible(i, !saved.isLayerVisible(i));
      view.clear();
      expect(pixel(view, saved, 0)).toEqual(white);
      expect(pixel(view, saved, 1)).toEqual(red);
    } finally {
      view.clear();
      saved.destroy();
    }
  } finally {
    raster.clear();
    doc.destroy();
  }
});

it("imports layers into an ordinary PDF without showing hidden content", () => {
  const base = new Uint8Array(readFileSync("artifacts/fixture.pdf"));
  const doc = new m.PDFDocument(base),
    editor = new AnnotationEditor(doc, base),
    raster = new TileRasterizer(doc);
  try {
    insert(editor, 1, taggedPdf("B", "OFF"));
    expect(pixel(raster, doc, 1)).toEqual(white);
    const saved = new m.PDFDocument(editor.export());
    try {
      expect(saved.countLayers()).toBe(1);
      expect(saved.isLayerVisible(0)).toBe(false);
    } finally {
      saved.destroy();
    }
  } finally {
    raster.clear();
    doc.destroy();
  }
});

it("merges untagged CAD layers, preserving their rules and layer order", () => {
  const data = (label: string, state: "ON" | "OFF") =>
    change(taggedPdf(label, state), (doc) => {
      const root = doc.getTrailer().get("Root");
      root.delete("StructTreeRoot");
      root.delete("MarkInfo");
      for (let i = 0; i < 2; i++) doc.findPage(i).delete("StructParents");
      doc.findPage(0).get("Annots", 0).delete("StructParent");
      const settings = root.get("OCProperties", "D");
      settings.put("AS", [{ Event: "Print", Category: ["Print"] }]);
      settings.put("RBGroups", [[root.get("OCProperties", "OCGs", 0)]]);
    });
  const a = data("A", "OFF"),
    b = data("B", "ON");
  const doc = new m.PDFDocument(a),
    editor = new AnnotationEditor(doc, a);
  try {
    insert(editor, 2, b);
    expect(editor.state().pageReadOnly).toBeNull();
    editor.apply({ action: "reorder-pages", order: [2, 3, 0, 1] });
    const saved = new m.PDFDocument(editor.export()),
      view = new TileRasterizer(saved);
    try {
      const properties = saved.getTrailer().get("Root", "OCProperties");
      for (const i of [0, 1]) {
        const id = properties.get("OCGs", i).asIndirect();
        expect(properties.get("D", "AS", i, "OCGs", 0).asIndirect()).toBe(id);
        expect(properties.get("D", "RBGroups", i, 0).asIndirect()).toBe(id);
      }
      expect(pixel(view, saved, 0)).toEqual(red);
      expect(pixel(view, saved, 2)).toEqual(white);
    } finally {
      view.clear();
      saved.destroy();
    }
  } finally {
    doc.destroy();
  }
});

it("does not split a table crossing the insertion point or damage the redo branch on invalid imports", () => {
  const data = change(taggedPdf("A", "ON"), (d, tree) => {
    const section = tree.get("K");
    const table = d.addObject({
      Type: "StructElem",
      S: "Table",
      P: section,
      K: section.get("K"),
    });
    table.get("K").forEach((el) => el.put("P", table));
    section.put("K", table);
  });
  const doc = new m.PDFDocument(data),
    editor = new AnnotationEditor(doc, data);
  try {
    insert(editor, 2, taggedPdf("B", "OFF"));
    editor.apply({ action: "undo" });
    const before = editor.state();
    expect(() => insert(editor, 1, taggedPdf())).toThrow("am Ende anhängen");
    const cyclic = change(taggedPdf(), (d, tree) => {
      const node = d.addObject({});
      node.put("Kids", [node]);
      tree.put("ParentTree", node);
    });
    expect(() => insert(editor, 2, cyclic)).toThrow("Tag-Verweise");
    const badLayer = change(taggedPdf("X", "ON"), (d) => {
      d.getTrailer()
        .get("Root", "OCProperties", "D")
        .put("OFF", [d.findPage(0)]);
    });
    expect(() => insert(editor, 2, badLayer)).toThrow("Ebenen");
    expect(editor.state()).toEqual(before);
    expect(doc.countPages()).toBe(2);
    editor.apply({ action: "redo" });
    expect(doc.countPages()).toBe(4);
    expect(doc.getTrailer().get("Root", "OCProperties", "OCGs").length).toBe(2);
  } finally {
    doc.destroy();
  }
});

it("remaps the parent key of a tagged form XObject and its MCR stream reference", () => {
  const data = change(taggedPdf(), (d, tree) => {
    const page = d.findPage(0);
    const x = d.addStream("/Figure <</MCID 0>> BDC 5 5 10 10 re f EMC", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, 20, 20],
      StructParents: 10,
      Resources: {},
    });
    page.get("Resources").put("XObject", { Fig: x });
    page.put("Contents", [page.get("Contents"), d.addStream("/Fig Do", {})]);
    const main = tree.get("K");
    const node = d.addObject({
      Type: "StructElem",
      S: "Figure",
      P: main,
      Pg: page,
      K: { Type: "MCR", Stm: x, MCID: 0 },
    });
    main.get("K").push(node);
    tree.get("ParentTree", "Nums").push(10);
    tree.get("ParentTree", "Nums").push([node]);
    tree.put("ParentTreeNextKey", 11);
  });
  const doc = new m.PDFDocument(data),
    editor = new AnnotationEditor(doc, data);
  try {
    insert(editor, 2, data);
    const saved = new m.PDFDocument(editor.export());
    try {
      const fig = saved.findPage(2).get("Resources", "XObject", "Fig");
      const nums = saved
        .getTrailer()
        .get("Root", "StructTreeRoot", "ParentTree", "Nums");
      expect(fig.get("StructParents").asNumber()).toBe(14);
      expect(nums.get(14).asNumber()).toBe(14);
      expect(nums.get(15, 0, "K", "Stm").asIndirect()).toBe(fig.asIndirect());
    } finally {
      saved.destroy();
    }
  } finally {
    doc.destroy();
  }
});
