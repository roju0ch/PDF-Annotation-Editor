import * as m from "mupdf";
export function orderForm(rotation: 0 | 90 = 0, saveOptions = "compress=yes") {
  const doc = new m.PDFDocument();
  const DR = { Font: { Helv: doc.addSimpleFont(new m.Font("Helvetica")) } };
  const string = (s: string) => doc.newString(s);
  for (let i = 0; i < 2; i++) {
    const p = doc.addPage(
      [10, 10, 410, 510],
      rotation,
      DR,
      "BT /Helv 13 Tf 40 445 Td (Bestellung) Tj ET",
    );
    p.put("CropBox", [20, 20, 400, 490]);
    p.put("Annots", []);
    doc.insertPage(-1, p);
  }
  const fields = doc.newArray();
  doc
    .getTrailer()
    .get("Root")
    .put(
      "AcroForm",
      doc.addObject({ Fields: fields, DR, DA: string("/Helv 12 Tf 0 g") }),
    );
  function field(name: string, type: string, extra: object = {}) {
    const f = doc.addObject({ T: string(name), FT: type, Kids: [], ...extra });
    fields.push(f);
    return f;
  }
  function widget(
    parent: m.PDFObject,
    rect: number[],
    extra: object = {},
    index = 0,
  ) {
    const p = doc.findPage(index);
    const w = doc.addObject({
      Type: "Annot",
      Subtype: "Widget",
      Rect: rect,
      P: p,
      Parent: parent,
      F: 4,
      ...extra,
    });
    parent.get("Kids").push(w);
    p.get("Annots").push(w);
  }
  const name = field("Name", "Tx", { V: string("Meyer"), MaxLen: 14 });
  widget(name, [40, 390, 250, 414]);
  widget(name, [60, 330, 240, 355], {}, 1);
  widget(field("Adresse", "Tx", { Ff: 4096 }), [40, 310, 250, 372]);
  const states = (on: string) => {
    const box = (content: string) =>
      doc.addStream("0 0 0 RG 1 1 16 16 re S " + content, {
        Type: "XObject",
        Subtype: "Form",
        BBox: [0, 0, 18, 18],
      });
    return {
      AP: { N: { Off: box(""), [on]: box("4 4 10 10 re f") } },
      AS: "Off",
    };
  };
  widget(
    field("Versand", "Btn", { V: "Off" }),
    [40, 260, 58, 278],
    states("Ja"),
  );
  const radio = field("Farbe", "Btn", { V: "Off", Ff: 32768 });
  widget(radio, [90, 260, 108, 278], states("Rot"));
  widget(radio, [140, 260, 158, 278], states("Blau"));
  const opt = [
    [string("a"), string("Klein")],
    [string("b"), string("Grösse B")],
  ];
  widget(
    field("Format", "Ch", { Opt: opt, Ff: 131072, V: string("a"), I: [0] }),
    [40, 206, 220, 230],
  );
  widget(
    field("Material", "Ch", {
      Opt: [string("Holz"), string("Stahl")],
      V: string("Holz"),
    }),
    [40, 130, 220, 185],
  );
  widget(
    field("Nummer", "Tx", { V: string("123"), Ff: 1 }),
    [40, 80, 160, 104],
  );
  widget(field("Aktion", "Btn", { Ff: 65536 }), [200, 80, 265, 104], {
    A: { S: "JavaScript", JS: string("/* never run */") },
  });
  const page = doc.loadPage(0),
    note = page.createAnnotation("Text");
  note.setRect([280, 100, 300, 120]);
  note.setContents("Original");
  note.update();
  page.destroy();
  const b = doc.saveToBuffer(saveOptions);
  try {
    return new Uint8Array(b.asUint8Array());
  } finally {
    b.destroy();
    doc.destroy();
  }
}
