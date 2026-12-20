import * as m from "mupdf";

// Two marked content sequences and a link with an object reference. All
// three share the same parent number tree, just as in a browser export.
export function taggedPdf(label = "B", layer?: "ON" | "OFF") {
  const doc = new m.PDFDocument();
  try {
    const font = doc.addSimpleFont(new m.Font("Helvetica"));
    const root = doc.getTrailer().get("Root");
    const group = doc.addObject({ Type: "OCG", Name: doc.newString("Masse") });
    if (layer)
      root.put("OCProperties", {
        OCGs: [group],
        D: { BaseState: layer, Order: [group], Locked: [group] },
        Configs: [
          { Name: doc.newString("Alle aus"), BaseState: "OFF", Order: [group] },
        ],
      });
    const tree = doc.addObject({ Type: "StructTreeRoot" });
    root.put("StructTreeRoot", tree);
    root.put("MarkInfo", { Marked: true, UserProperties: true });
    root.put("Lang", doc.newString("de-CH"));
    const section = doc.addObject({
      Type: "StructElem",
      S: "Document",
      P: tree,
    });
    tree.put("K", section);
    const paragraphs = [0, 1].map((i) => {
      const page = doc.addPage(
        [0, 0, 300, 400],
        0,
        { Font: { F: font }, ...(layer ? { Properties: { L: group } } : {}) },
        `/P <</MCID 0>> BDC BT /F 20 Tf 30 300 Td (${label}${i + 1}) Tj ET EMC ${layer ? "/OC /L BDC 1 0 0 rg 50 50 200 100 re f EMC" : ""}`,
      );
      doc.insertPage(-1, page);
      page.put("StructParents", i);
      return doc.addObject({
        Type: "StructElem",
        S: "P",
        P: section,
        Pg: page,
        K: 0,
      });
    });
    const first = doc.findPage(0);
    const link = doc.addObject({
      Type: "Annot",
      Subtype: "Link",
      Rect: [30, 295, 65, 320],
      Dest: [doc.findPage(1), "Fit"],
      StructParent: 2,
    });
    first.put("Annots", [link]);
    const ref = doc.addObject({
      Type: "StructElem",
      S: "Link",
      P: section,
      Pg: first,
      K: { Type: "OBJR", Obj: link },
    });
    section.put("K", [paragraphs[0], ref, paragraphs[1]]);
    tree.put(
      "ParentTree",
      doc.addObject({ Nums: [0, [paragraphs[0]], 1, [paragraphs[1]], 2, ref] }),
    );
    tree.put("ParentTreeNextKey", 3);
    const buffer = doc.saveToBuffer("compress=yes");
    try {
      return new Uint8Array(buffer.asUint8Array());
    } finally {
      buffer.destroy();
    }
  } finally {
    doc.destroy();
  }
}
