import { freeTextFontResource, resolveFreeTextFont } from "./freeTextFonts";
import * as mupdf from "mupdf";
import { measureFreeText, resizeFreeText } from "./freeText";
import type { FreeTextFrame, FreeTextPreviewRequest } from "./types";

/** Only the selected text field is writable in this scratch PDF. The source
 * page, its potentially large resources, and its undo/redo journal stay shared read-only. */
export class FreeTextPreview {
  private doc = new mupdf.PDFDocument();
  private page: mupdf.PDFPage;
  private annotation: mupdf.PDFAnnotation;
  private metrics: ReturnType<typeof measureFreeText>;

  constructor(
    sourceDoc: mupdf.PDFDocument,
    source: mupdf.PDFPage,
    original: mupdf.PDFAnnotation,
  ) {
    const sheet = this.doc.addPage([0, 0, 1, 1], 0, {}, "");
    for (const key of ["MediaBox", "CropBox", "Rotate", "UserUnit"]) {
      const value = source.getObject().getInheritable(key);
      if (!value.isNull()) sheet.put(key, this.doc.graftObject(value));
    }
    this.doc.insertPage(-1, sheet);
    this.page = this.doc.loadPage(0);
    this.annotation = this.page.createAnnotation("FreeText");
    try {
      const object = this.annotation.getObject(),
        from = original.getObject();
      for (const key of [
        "Rect",
        "Rotate",
        "Contents",
        "DA",
        "Q",
        "C",
        "CA",
        "RD",
        "BS",
        "Border",
        "BE",
        "F",
        "Lang",
        "PDFAnnotationEditorAutoSize",
        "PDFAnnotationEditorPreferredHeight",
      ]) {
        const value = from.get(key);
        if (value.isNull()) object.delete(key);
        else object.put(key, this.doc.graftObject(value));
      }
      // DA resource names are local to the originating PDF.
      const { key, resource } = freeTextFontResource(
        sourceDoc,
        original,
        source,
      );
      if (!resource.isNull()) {
        sheet.put("Resources", {
          Font: { [key]: this.doc.graftObject(resource) },
        });
      }
      resolveFreeTextFont(this.doc, this.annotation, this.page);
      this.metrics = measureFreeText(this.doc, this.annotation, this.page);
      this.doc.enableJournal();
    } catch (error) {
      this.destroy();
      throw error;
    }
  }

  destroy() {
    this.annotation.destroy();
    this.page.destroy();
    this.doc.destroy();
  }

  render(
    request: FreeTextPreviewRequest,
    source: mupdf.PDFPage,
    contents: mupdf.DisplayList,
  ): FreeTextFrame | undefined {
    this.doc.beginOperation("Vorschau");
    try {
      const old = this.annotation.getRect();
      const rect = resizeFreeText(
        this.doc,
        this.annotation,
        this.page,
        request.drag,
        this.metrics,
      );
      const bounds = source.getBounds();
      const [x0, y0, x1, y1] = request.clip;
      const left = Math.max(bounds[0], x0, Math.min(old[0], rect[0]) - 2);
      const top = Math.max(bounds[1], y0, Math.min(old[1], rect[1]) - 2);
      const right = Math.min(bounds[2], x1, Math.max(old[2], rect[2]) + 2);
      const bottom = Math.min(bounds[3], y1, Math.max(old[3], rect[3]) + 2);
      if (right <= left || bottom <= top) return;
      const scale = Math.min(
        request.scale,
        2048 / Math.max(right - left, bottom - top),
        Math.sqrt(1_000_000 / ((right - left) * (bottom - top))),
      );
      const box: mupdf.Rect = [
        Math.floor(left * scale),
        Math.floor(top * scale),
        Math.ceil(right * scale),
        Math.ceil(bottom * scale),
      ];
      const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, box, true);
      try {
        pix.clear(255);
        const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pix);
        try {
          const matrix = mupdf.Matrix.scale(scale, scale);
          contents.run(device, matrix);
          for (const a of source.getAnnotations())
            (a.getObject().asIndirect() === request.annotationId
              ? this.annotation
              : a
            ).run(device, matrix);
          source.runPageWidgets(device, matrix);
          device.close();
        } finally {
          device.destroy();
        }
        return {
          rect: mupdf.Rect.transform(
            rect,
            mupdf.Matrix.invert(source.getTransform()),
          ),
          box: mupdf.Rect.transform(
            box,
            mupdf.Matrix.scale(1 / scale, 1 / scale),
          ),
          width: pix.getWidth(),
          height: pix.getHeight(),
          pixels: new Uint8ClampedArray(pix.getPixels()),
        };
      } finally {
        pix.destroy();
      }
    } finally {
      this.doc.abandonOperation();
    }
  }
}
