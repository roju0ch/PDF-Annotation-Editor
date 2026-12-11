import * as mupdf from "mupdf";

export function freeTextFontKey(a: mupdf.PDFAnnotation) {
  return (
    /\/([^\s/]+)\s+[-+.\d]+\s+Tf\b/.exec(
      a.getObject().get("DA").asString(),
    )?.[1] ?? a.getDefaultAppearance().font
  );
}

/** The DA can reference an annotation-local, page or AcroForm font resource. */
export function freeTextFontResource(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
) {
  const key = freeTextFontKey(a);
  let resource = a.getObject().get("AP", "N", "Resources", "Font", key);
  if (resource.isNull()) {
    const resources = page.getObject().getInheritable("Resources");
    if (!resources.isNull()) resource = resources.get("Font", key);
  }
  if (resource.isNull())
    resource = doc.getTrailer().get("Root", "AcroForm", "DR", "Font", key);
  return { key, resource };
}

const aliases: Record<string, string> = {
  Helvetica: "Helv",
  Courier: "Cour",
  "Times-Roman": "TiRo",
};

/** MuPDF recognizes the regular Base-14 abbreviations in /DA. */
export function resolveFreeTextFont(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
) {
  if (a.getType() !== "FreeText") return;
  const { key, resource } = freeTextFontResource(doc, a, page);
  if (
    resource.isNull() ||
    !resource.get("FontDescriptor").isNull() ||
    !resource.get("DescendantFonts").isNull()
  )
    return;
  const alias = aliases[resource.get("BaseFont").asName()];
  if (alias && key !== alias) {
    const { size, color } = a.getDefaultAppearance();
    a.setDefaultAppearance(alias, size, color);
  }
}

export type ImportedFont = {
  key: string;
  resource: mupdf.PDFObject;
  font: mupdf.Font;
};

export function importedFreeTextFont(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
): ImportedFont | undefined {
  const { key, resource } = freeTextFontResource(doc, a, page);
  if (resource.isNull()) {
    if (key === a.getDefaultAppearance().font) return;
  } else {
    const name = resource.get("BaseFont").asName();
    const descendant = resource.get("DescendantFonts", 0);
    const face = descendant.isNull() ? resource : descendant;
    for (const kind of ["FontFile2", "FontFile3", "FontFile"]) {
      const stream = face.get("FontDescriptor", kind);
      if (!stream.isStream()) continue;
      const data = stream.readStream();
      try {
        return { key, resource, font: new mupdf.Font(name, data) };
      } finally {
        data.destroy();
      }
    }
    if (aliases[name] === a.getDefaultAppearance().font) return;
    if (
      /^(Helvetica|Courier)(-(Bold|Oblique|BoldOblique))?$|^Times-(Roman|Italic|Bold|BoldItalic)$|^(Symbol|ZapfDingbats)$/.test(
        name,
      )
    )
      return { key, resource, font: new mupdf.Font(name) };
  }
  throw new Error(
    `Die Originalschrift „${key}“ des Textfelds lässt sich nicht für eine neue PDF-Darstellung verwenden.`,
  );
}
