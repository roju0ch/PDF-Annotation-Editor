import type { PDFDocument, PDFGraftMap, PDFObject } from "mupdf";

export type ApplyCatalog = (map: PDFGraftMap) => void;

export function items(array: PDFObject): PDFObject[] {
  if (array.isNull()) return [];
  if (!array.isArray() || array.length > 200000)
    throw new Error("Ungültige oder zu große PDF-Liste.");
  return Array.from({ length: array.length }, (_, i) => array.get(i));
}

export function visitImportDictionaries(
  doc: PDFDocument,
  check: (object: PDFObject) => void,
) {
  if (doc.countObjects() > 200000)
    throw new Error("Die PDF enthält zu viele Objekte zum Hinzufügen.");
  const seen = new Set<number>();
  let visited = 0;
  const visit = (object: PDFObject, depth: number) => {
    if (object.isIndirect()) {
      const id = object.asIndirect();
      if (seen.has(id)) return;
      seen.add(id);
    }
    if (++visited > 500000 || depth > 200)
      throw new Error("Die PDF-Verweisstruktur ist zu komplex zum Hinzufügen.");
    if (object.isDictionary()) check(object);
    if (object.isDictionary() || object.isArray())
      object.forEach((child) => visit(child, depth + 1));
  };
  visit(doc.getTrailer().get("Root"), 0);
}
