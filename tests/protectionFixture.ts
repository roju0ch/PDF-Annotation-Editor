import * as m from "mupdf";
export function protection(permissions: number, password = "") {
  return (
    `encrypt=aes-256,owner-password=owner-test,permissions=${permissions}` +
    (password ? ",user-password=" + password : "")
  );
}
export function protectedPlan(
  permissions: number,
  password = "",
  rotation: 0 | 90 | 180 | 270 = 0,
) {
  const doc = new m.PDFDocument();
  doc.insertPage(
    -1,
    doc.addPage(
      [0, 0, 360, 480],
      rotation,
      { Font: { Helv: doc.addSimpleFont(new m.Font("Helvetica")) } },
      "BT /Helv 14 Tf 35 420 Td (Plan) Tj ET 0 0 1 rg 60 70 40 20 re f",
    ),
  );
  const p = doc.loadPage(0);
  const note = p.createAnnotation("Text");
  note.setRect([30, 110, 50, 130]);
  note.setContents("Original");
  note.update();
  p.destroy();
  const b = doc.saveToBuffer(protection(permissions, password));
  try {
    return new Uint8Array(b.asUint8Array());
  } finally {
    b.destroy();
    doc.destroy();
  }
}
