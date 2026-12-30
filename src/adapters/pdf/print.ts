import * as m from "mupdf";

// Without a saved appearance MuPDF may print the export code of a combo,
// or an empty inherited list box. Draw the selected label on the paper only.
function missingChoices(page: m.PDFPage, pix: m.Pixmap, ctm: m.Matrix) {
  const missing = page
    .getWidgets()
    .filter(
      (w) =>
        w.isChoice() &&
        w.getFlags() & m.PDFAnnotation.IS_PRINT &&
        !(
          w.getFlags() &
          (m.PDFAnnotation.IS_HIDDEN | m.PDFAnnotation.IS_INVISIBLE)
        ) &&
        !(w.getFieldFlags() & m.PDFWidget.CH_FIELD_IS_MULTI_SELECT) &&
        !w.getObject().get("AP", "N").isStream() &&
        w.getObject().getInheritable("Opt").length <= 2000,
    );
  if (!missing.length) return;
  const device = new m.DrawDevice(m.Matrix.identity, pix),
    font = new m.Font("Helvetica");
  const matrix = m.Matrix.concat(page.getTransform(), ctm);
  try {
    for (const w of missing) {
      const value = w.getValue();
      const index = w.getOptions(true).indexOf(value);
      const label = w.getOptions()[index];
      if (!label || (w.isComboBox() && value === label)) continue;
      const rect = w.getObject().get("Rect");
      const [x, y, r, b] = [0, 1, 2, 3].map((i) => rect.get(i).asNumber());
      if (!Number.isFinite(x + y + r + b) || r - x <= 4 || b - y <= 4) continue;
      const width = Array.from(label).reduce(
        (sum, ch) => sum + font.advanceGlyph(font.encodeCharacter(ch)),
        0,
      );
      const size = Math.min(
        12,
        (b - y) * 0.7,
        (r - x - 4) / Math.max(1, width),
      );
      const box = new m.Path(),
        text = new m.Text();
      try {
        box.rect(x + 1, y + 1, r - 1, b - 1);
        device.fillPath(box, false, matrix, m.ColorSpace.DeviceGray, [1], 1);
        text.showString(
          font,
          [size, 0, 0, size, x + 2, (b + y) / 2 - size * 0.3],
          label,
        );
        device.fillText(text, matrix, m.ColorSpace.DeviceGray, [0], 1);
      } finally {
        text.destroy();
        box.destroy();
      }
    }
    device.close();
  } finally {
    device.destroy();
    font.destroy();
  }
}

// Sticky-note popups are viewer UI. Print the user's text next to its icon on
// the print surface only. No journal writes (including an abandoned operation,
// which could discard redo), no DOM, and no PDF objects from the source.
function captions(
  page: m.PDFPage,
  pix: m.Pixmap,
  ctm: m.Matrix,
  own: ReadonlySet<number>,
) {
  const notes = page
    .getAnnotations()
    .filter(
      (a) =>
        a.getType() === "Text" &&
        own.has(a.getObject().asIndirect()) &&
        a.getContents().trim(),
    );
  if (!notes.length) return;
  const [left, top, right, bottom] = page.getBounds();
  const device = new m.DrawDevice(m.Matrix.identity, pix),
    font = new m.Font("Helvetica");
  try {
    for (const note of notes) {
      const [, y, x] = note.getBounds(),
        size = 10;
      const limit = Math.min(260, right - left - 8);
      const lines: string[] = [];
      let line = "",
        width = 0,
        max = 0;
      for (const ch of note.getContents().replace(/\r\n?/g, "\n")) {
        const advance = font.advanceGlyph(font.encodeCharacter(ch)) * size;
        if (ch === "\n" || width + advance > limit) {
          max = Math.max(max, width);
          lines.push(line);
          line = "";
          width = 0;
        }
        if (ch !== "\n") {
          line += ch;
          width += advance;
        }
      }
      lines.push(line);
      const w = Math.max(max, width) + 8,
        h = lines.length * 12 + 6;
      if (h > bottom - top || w > right - left)
        throw new Error(
          "Eine Notiz ist zu lang für das Druckblatt. Bitte kürzen oder aufteilen.",
        );
      const tx = Math.max(left, Math.min(x + 2, right - w)),
        ty = Math.max(top, Math.min(y, bottom - h));
      const box = new m.Path(),
        text = new m.Text();
      try {
        box.rect(tx, ty, tx + w, ty + h);
        device.fillPath(
          box,
          false,
          ctm,
          m.ColorSpace.DeviceRGB,
          [1, 0.97, 0.68],
          1,
        );
        lines.forEach((line, i) =>
          text.showString(
            font,
            [size, 0, 0, -size, tx + 4, ty + 12 + i * 12],
            line,
          ),
        );
        device.fillText(text, ctm, m.ColorSpace.DeviceRGB, [0, 0, 0], 1);
      } finally {
        text.destroy();
        box.destroy();
      }
    }
    device.close();
  } finally {
    device.destroy();
    font.destroy();
  }
}

/** Only called after permission to print has been checked. Produce print
 * surfaces with the displayed CropBox's physical dimensions, preserving /Rotate.
 * Even the high-quality path transfers no interactive source objects. */
export function printRaster(
  doc: m.PDFDocument,
  highQuality: boolean,
  own: ReadonlySet<number>,
) {
  const output = new m.PDFDocument();
  let total = 0;
  try {
    for (let i = 0; i < doc.countPages(); i++) {
      const p = doc.loadPage(i);
      try {
        const [x, y, r, b] = p.getBounds();
        const rotation = (((p.getObject().getInheritable("Rotate").asNumber() %
          360) +
          360) %
          360) as 0 | 90 | 180 | 270;
        const w = rotation % 180 ? b - y : r - x,
          h = rotation % 180 ? r - x : b - y;
        const scale = Math.min(
          (highQuality ? 300 : 150) / 72,
          8192 / Math.max(w, h),
          Math.sqrt(16000000 / (w * h)),
        );
        total += Math.ceil(w * scale) * Math.ceil(h * scale);
        if (total > 120000000)
          throw new Error("Diese PDF ist für die lokale Druckkopie zu gross.");
        const matrix = m.Matrix.concat(
          m.Matrix.rotate(-rotation),
          m.Matrix.scale(scale, scale),
        );
        const pix = p.toPixmap(
          matrix,
          m.ColorSpace.DeviceRGB,
          false,
          true,
          "Print",
        );
        try {
          missingChoices(p, pix, matrix);
          captions(p, pix, matrix, own);
          const image = new m.Image(pix);
          try {
            const target = output.addPage(
              [0, 0, w, h],
              rotation,
              { XObject: { Sheet: output.addImage(image) } },
              `q ${w.toFixed(5)} 0 0 ${h.toFixed(5)} 0 0 cm /Sheet Do Q`,
            );
            output.insertPage(-1, target);
          } finally {
            image.destroy();
          }
        } finally {
          pix.destroy();
        }
      } finally {
        p.destroy();
      }
      m.shrinkStore(50);
    }
    const buffer = output.saveToBuffer("compress=yes");
    try {
      if (buffer.length > 150 * 1024 * 1024)
        throw new Error("Die Druckkopie überschreitet 150 MB.");
      return new Uint8Array(buffer.asUint8Array());
    } finally {
      buffer.destroy();
    }
  } finally {
    output.destroy();
  }
}
