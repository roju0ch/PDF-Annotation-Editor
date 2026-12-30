import * as m from "mupdf";

// Synthetic catalog structure only. The payload is not a signed credential.
export function withContentCredentials(
  bytes: Uint8Array,
  marker: string,
  amend?: (doc: m.PDFDocument, spec: m.PDFObject) => void,
) {
  const doc = new m.PDFDocument(bytes);
  try {
    const root = doc.getTrailer().get("Root");
    const name = doc.newString("Content Credentials");
    const file = doc.addStream(marker, {
      Type: "EmbeddedFile",
      Subtype: "application/c2pa",
    });
    const spec = doc.addObject({
      Type: "Filespec",
      F: name,
      UF: name,
      AFRelationship: "C2PA_Manifest",
      EF: { F: file },
    });
    root.put("AF", [spec]);
    if (root.get("Names").isNull()) root.put("Names", {});
    root.get("Names").put("EmbeddedFiles", { Names: [name, spec] });
    amend?.(doc, spec);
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
