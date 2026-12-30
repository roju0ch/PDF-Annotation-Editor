import type { PdfAccess } from "./access";
import * as mupdf from "mupdf";
import type { OcrWord } from "../../core/annotations/model";
import type { OcrImage } from "./types";

export function ocrRestriction(access: PdfAccess, readOnly: string | null) {
  if (readOnly) return readOnly;
  return access.allows("copy") && access.allows("edit")
    ? null
    : "Für die Texterkennung muss die PDF Kopieren und Bearbeiten erlauben.";
}

// Both the initial raster and the journal command (including export replay)
// check the original page contents. Annotations and widgets are never inputs.
function checkScan(page: mupdf.PDFPage) {
  const list = page.toDisplayList(false);
  try {
    const text = list.toStructuredText("preserve-images");
    try {
      if (text.asText().trim())
        throw new Error(
          "Diese Seite enthält bereits Text. Sie wird übersprungen, auch wenn nur ein Teil der Seite lesbar ist.",
        );
      let image = false;
      text.walk({
        onImageBlock(_box, _matrix, source) {
          image = true;
          source.destroy();
        },
      });
      if (!image)
        throw new Error("Diese Seite enthält kein Bild für die Texterkennung.");
    } finally {
      text.destroy();
    }
  } finally {
    list.destroy();
  }
}

export function renderScan(page: mupdf.PDFPage): OcrImage {
  checkScan(page);
  const [x, y, right, bottom] = page.getBounds();
  const width = right - x,
    height = bottom - y;
  // A single grey channel and a bounded raster even on A0 plans.
  const scale = Math.min(
    240 / 72,
    Math.sqrt(4_000_000 / (width * height)),
    4096 / Math.max(width, height),
  );
  const pix = page.toPixmap(
    [scale, 0, 0, scale, -x * scale, -y * scale],
    mupdf.ColorSpace.DeviceGray,
    false,
    false,
  );
  try {
    return {
      pixels: new Uint8Array(pix.getPixels()),
      width: pix.getWidth(),
      height: pix.getHeight(),
      scale,
    };
  } finally {
    pix.destroy();
    mupdf.shrinkStore(50);
  }
}

function copyDictionary(doc: mupdf.PDFDocument, source: mupdf.PDFObject) {
  const copy = doc.newDictionary();
  if (!source.isNull()) source.forEach((value, key) => copy.put(key, value));
  return copy;
}

export function addOcrLayer(
  doc: mupdf.PDFDocument,
  page: mupdf.PDFPage,
  words: OcrWord[],
) {
  checkScan(page);
  if (!words.length || words.length > 10_000)
    throw new Error("Ungültige Anzahl erkannter Wörter.");
  const [left, top, right, bottom] = page.getBounds();
  const toPdf = mupdf.Matrix.invert(page.getTransform());
  const object = page.getObject();
  // Resources and Font can both be inherited or shared with unrelated pages.
  const resources = copyDictionary(doc, object.getInheritable("Resources"));
  const fonts = copyDictionary(doc, resources.get("Font"));
  let name = "OCR";
  for (let i = 1; !fonts.get(name).isNull(); i++) name = "OCR" + i;
  const font = new mupdf.Font("Helvetica");
  try {
    const commands = ["q", "BT", "/" + name + " 1 Tf", "3 Tr"];
    let count = 0;
    for (const { text, rect } of words) {
      const [x, y, x1, y1] = rect;
      count += text.length;
      if (
        !text ||
        text.length > 256 ||
        count > 100_000 ||
        /[\s\p{Cc}]/u.test(text) ||
        rect.length !== 4 ||
        !rect.every(Number.isFinite) ||
        x < 0 ||
        y < 0 ||
        x1 <= x ||
        y1 <= y ||
        x1 > right - left ||
        y1 > bottom - top
      )
        throw new Error("Ungültiges Ergebnis der Texterkennung.");
      // addFont creates an Identity-H font with a ToUnicode map. Only hex
      // glyph IDs enter the stream, never strings supplied by the scan.
      let advance = 0,
        hex = "";
      for (const char of text) {
        const glyph = font.encodeCharacter(char.codePointAt(0)!);
        if (!glyph) throw new Error("Unbekanntes Zeichen im erkannten Text.");
        advance += font.advanceGlyph(glyph);
        hex += glyph.toString(16).padStart(4, "0");
      }
      // MuPDF's Helvetica ascender is 1.075 em, its descender -0.299 em.
      // Scale the complete selection quad to the detected ink bounds.
      const size = (y1 - y) / 1.374;
      const matrix = mupdf.Matrix.concat(
        [(x1 - x) / advance, 0, 0, -size, left + x, top + y + 1.075 * size],
        toPdf,
      );
      if (!matrix.every(Number.isFinite))
        throw new Error("Ungültige PDF-Seitenkoordinaten.");
      commands.push(
        matrix.map((n) => n.toFixed(6)).join(" ") + " Tm <" + hex + "> Tj",
      );
    }
    commands.push("ET", "Q", "");
    // MuPDF 1.28.6 caches addFont by face even across undo/abandonOperation.
    // Import from a temporary document so retries never use a deleted object.
    const source = new mupdf.PDFDocument();
    try {
      fonts.put(name, doc.graftObject(source.addFont(font)));
    } finally {
      source.destroy();
    }
    resources.put("Font", fonts);
    object.put("Resources", resources);
    // Prepend an isolated invisible stream. Existing streams may leave a
    // non-default clipping path or transformation at the end of the page.
    const original = object.get("Contents");
    const streams = doc.newArray();
    streams.push(doc.addStream(commands.join("\n"), {}));
    if (original.isArray()) original.forEach((s) => streams.push(s));
    else streams.push(original);
    object.put("Contents", streams);
  } finally {
    font.destroy();
  }
}
