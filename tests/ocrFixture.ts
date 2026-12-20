import * as m from "mupdf";

// Render a label to pixels in a separate document so the fixture has no
// searchable text at all, even in the resources of the embedded image.
function scan(doc: m.PDFDocument) {
  const source = new m.PDFDocument();
  const font = source.addObject({
    Type: "Font",
    Subtype: "Type1",
    BaseFont: "Helvetica",
    Encoding: "WinAnsiEncoding",
  });
  const text = Buffer.from("Prüfbericht Straße", "latin1").toString("hex");
  source.insertPage(
    -1,
    source.addPage(
      [0, 0, 300, 80],
      0,
      { Font: { F: font } },
      "BT /F 28 Tf 12 26 Td <" + text + "> Tj ET",
    ),
  );
  const page = source.loadPage(0);
  const pix = page.toPixmap(m.Matrix.scale(3, 3), m.ColorSpace.DeviceGray);
  const image = new m.Image(pix);
  try {
    return doc.addImage(image);
  } finally {
    image.destroy();
    pix.destroy();
    page.destroy();
    source.destroy();
  }
}

export function ocrFixture() {
  const doc = new m.PDFDocument();
  try {
    const resources = doc.addObject({
      XObject: { Scan: scan(doc) },
      Font: {
        OCR: doc.addObject({
          Type: "Font",
          Subtype: "Type1",
          BaseFont: "Courier",
        }),
      },
    });
    const first = doc.addPage(
      [0, 0, 540, 460],
      90,
      resources,
      "0 0 1 RG 3 w 35 45 470 370 re S",
    );
    first.put("CropBox", [20, 30, 520, 430]);
    // Crop-local (40,100)-(340,180) when displayed with Rotate=90.
    first.put("Contents", [
      first.get("Contents"),
      doc.addStream("q 0 300 -80 0 200 70 cm /Scan Do Q", {}),
    ]);
    doc.insertPage(-1, first);
    const page = doc.loadPage(0);
    const comment = page.createAnnotation("FreeText");
    comment.setRect([60, 235, 330, 280]);
    comment.setDefaultAppearance("Helv", 22, [0, 0, 0]);
    comment.setContents("Kommentar");
    comment.update();
    page.destroy();
    doc.insertPage(
      -1,
      doc.addPage(
        [0, 0, 3370, 2384],
        0,
        resources,
        "0 0 1 RG 3 w 40 40 3290 2304 re S q 600 0 0 160 200 1800 cm /Scan Do Q",
      ),
    );
    const buffer = doc.saveToBuffer("compress=yes");
    try {
      return Buffer.from(buffer.asUint8Array());
    } finally {
      buffer.destroy();
    }
  } finally {
    doc.destroy();
  }
}
