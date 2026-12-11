import { importedFreeTextFont, type ImportedFont } from "./freeTextFonts";
import * as mupdf from "mupdf";
import {
  explicitGlyphs,
  glyphForm,
  glyphSample,
  type Glyph,
} from "./freeTextGlyphs";
import { rectCorners } from "../../core/annotations/image";
import type { FreeTextDrag } from "../../core/annotations/model";
import { transform } from "../../core/viewport";

const AUTO_SIZE_KEY = "PDFAnnotationEditorAutoSize";
const HEIGHT_KEY = "PDFAnnotationEditorPreferredHeight";
const PADDING = 4;
const PAGE_MARGIN = 2;
const MAX_TEXT_WIDTH = 480;

export function isAutoFreeText(a: mupdf.PDFAnnotation) {
  return (
    a.getType() === "FreeText" &&
    a.getObject().get(AUTO_SIZE_KEY).asNumber() === 1
  );
}

export function markAutoFreeText(a: mupdf.PDFAnnotation, enabled: boolean) {
  if (enabled) a.getObject().put(AUTO_SIZE_KEY, 1);
  else a.getObject().delete(AUTO_SIZE_KEY);
  a.getObject().delete(HEIGHT_KEY);
}

export function preferredTextHeight(a: mupdf.PDFAnnotation) {
  const n = a.getObject().get(HEIGHT_KEY);
  return n.isNumber() && n.asNumber() >= 0 ? n.asNumber() : undefined;
}

const normalized = (text: string) =>
  text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, "    ");

/** Read the actual native fonts, including MuPDF's embedded Unicode fallbacks. */
function glyphMetrics(a: mupdf.PDFAnnotation) {
  const glyphs = new Map<string, Glyph>();
  let missing = false;
  const device = new mupdf.Device({
    fillText(text) {
      text.walk({
        showGlyph(font, _matrix, glyph, unicode) {
          if (glyph === 0) missing = true;
          if (unicode >= 0 && glyph > 0) {
            const width = font.advanceGlyph(glyph);
            if (Number.isFinite(width))
              glyphs.set(String.fromCodePoint(unicode), {
                font,
                id: glyph,
                width,
              });
          }
        },
      });
    },
  });
  try {
    a.run(device, mupdf.Matrix.identity);
    device.close();
  } finally {
    device.destroy();
  }
  return { glyphs, missing };
}

function coversText(native: ReturnType<typeof glyphMetrics>, text: string) {
  return (
    !native.missing &&
    [...text].every((c) => c === "\n" || native.glyphs.has(c))
  );
}

function verticalMetrics(list: mupdf.DisplayList) {
  let ascent = 0,
    descent = 0;
  const structured = list.toStructuredText({});
  try {
    structured.walk({
      onChar(_c, origin, _font, _size, q) {
        const dx = q[2] - q[0],
          dy = q[3] - q[1],
          length = Math.hypot(dx, dy);
        if (!length) return;
        const upX = dy / length,
          upY = -dx / length;
        ascent = Math.max(
          ascent,
          (q[0] - origin[0]) * upX + (q[1] - origin[1]) * upY,
        );
        descent = Math.max(
          descent,
          -(q[4] - origin[0]) * upX - (q[5] - origin[1]) * upY,
        );
      },
    });
  } finally {
    structured.destroy();
    list.destroy();
  }
  return { ascent, descent };
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function measuredLines(
  text: string,
  size: number,
  widths: Map<string, number>,
  maxWidth: number,
) {
  const lines: string[] = [];
  const advance = (character: string) => {
    const width = widths.get(character);
    if (width === undefined)
      throw new Error(
        `Das Zeichen „${character}“ wird von den verfügbaren PDF-Schriften nicht unterstützt. Bitte den Text anpassen.`,
      );
    return width * size;
  };
  for (const paragraph of normalized(text).split("\n")) {
    let line = "",
      width = 0;
    for (const { segment: cluster } of graphemes.segment(paragraph)) {
      const next = Array.from(cluster).reduce((sum, c) => sum + advance(c), 0);
      if (next > maxWidth)
        throw new Error(
          "Die Schrift ist für diese Seite zu groß. Bitte eine kleinere Schriftgröße wählen.",
        );
      if (line && width + next > maxWidth) {
        const split = line.lastIndexOf(" ");
        if (split > 0) {
          lines.push(line.slice(0, split));
          line = line.slice(split + 1);
          width = [...line].reduce((sum, c) => sum + advance(c), 0);
        } else {
          lines.push(line);
          line = "";
          width = 0;
        }
      }
      // A long suffix after a word boundary can still fill the next line.
      if (line && width + next > maxWidth) {
        lines.push(line);
        line = "";
        width = 0;
      }
      line += cluster;
      width += next;
    }
    lines.push(line);
  }
  return { lines, advance };
}

/** Measure every glyph, even if the current appearance clips some of the text. */
export function measureFreeText(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
  imported = importedFreeTextFont(doc, a, page),
) {
  const rect = a.getRect(),
    text = a.getContents();
  if (text.length > 10000)
    throw new Error("Text ist zu lang (höchstens 10.000 Zeichen).");
  const matrix = page.getTransform();
  const unit = Math.hypot(matrix[0], matrix[1]);
  const size = (a.getDefaultAppearance().size || 12) * unit;
  const previous = imported ? glyphMetrics(a).glyphs : undefined;
  // Native regeneration can overwrite a normal appearance shared by a second annotation.
  a.getObject().delete("AP");
  a.setRect([0, 0, 100000, 100000]);
  const shown = normalized(text);
  a.setContents(shown);
  a.update();
  const native = glyphMetrics(a);
  const explicit =
    imported || !coversText(native, shown)
      ? explicitGlyphs(
          shown,
          a.getDefaultAppearance().font,
          native.glyphs,
          imported?.font,
          previous,
        )
      : undefined;
  const widths = new Map(
    Array.from(explicit ?? native.glyphs, ([c, g]) => [c, g.width]),
  );
  const { ascent, descent } = verticalMetrics(
    explicit ? glyphSample(explicit, size) : a.toDisplayList(),
  );
  a.setContents(text);
  a.setRect(rect);
  return {
    text,
    size,
    widths,
    explicit,
    imported,
    descent,
    layouts: new Map<number, { lines: string[]; height: number }>(),
    padding:
      PADDING + a.getBorderWidth() * unit + Math.max(0, ascent - size * 0.8),
  };
}
type TextMetrics = ReturnType<typeof measureFreeText>;

function textHeight(m: TextMetrics, lines: string[]) {
  return (
    2 * m.padding + m.size * 0.8 + (lines.length - 1) * m.size * 1.2 + m.descent
  );
}
function wrapAtWidth(m: TextMetrics, width: number) {
  return measuredLines(m.text, m.size, m.widths, width - 2 * m.padding - 0.5)
    .lines;
}
function pageToText(a: mupdf.PDFAnnotation, page: mupdf.PDFPage) {
  return mupdf.Matrix.rotate(
    a.getObject().get("Rotate").asNumber() -
      page.getObject().getInheritable("Rotate").asNumber(),
  );
}

function layoutAtWidth(
  a: mupdf.PDFAnnotation,
  m: TextMetrics,
  rotation: mupdf.Matrix,
  width: number,
) {
  const cached = m.layouts.get(width);
  if (cached) return cached;
  const lines = wrapAtWidth(m, width);
  if (m.explicit) return { lines, height: textHeight(m, lines) };
  const rect = a.getRect(),
    object = a.getObject(),
    border = object.get("BS");
  const innerWidth = width - 2 * m.padding;
  // MuPDF can wrap a font fallback run again. Measure its final baseline in
  // the same native text rectangle, including hard breaks and trailing blank lines.
  const leading = m.size * 1.2;
  const probeHeight = (m.text.length + 3) * leading;
  const marker = normalized(m.text).match(/\S/u)?.[0] ?? ".";
  let baseline = 0;
  try {
    object.put("BS", { W: 0 });
    a.setRect(
      mupdf.Rect.transform(
        [0, 0, innerWidth, probeHeight],
        mupdf.Matrix.invert(rotation),
      ),
    );
    a.setContents(lines.join("\n") + "\n" + marker);
    a.update();
    const list = a.toDisplayList(),
      text = list.toStructuredText({});
    try {
      text.walk({
        onChar(_c, origin) {
          baseline = Math.max(
            baseline,
            origin[0] * rotation[1] + origin[1] * rotation[3],
          );
        },
      });
    } finally {
      text.destroy();
      list.destroy();
    }
  } finally {
    if (border.isNull()) object.delete("BS");
    else object.put("BS", border);
    a.setContents(m.text);
    a.setRect(rect);
  }
  const layout = {
    lines,
    height: Math.max(
      textHeight(m, lines),
      2 * m.padding + baseline - leading + m.descent,
    ),
  };
  // One measurement belongs to one field and orientation. Reuse native line
  // layouts for vertical drags and the repeated width probes at a page edge.
  if (m.layouts.size >= 32) m.layouts.delete(m.layouts.keys().next().value!);
  m.layouts.set(width, layout);
  return layout;
}

/** Generate native FreeText AP text, then wrap it in a padded native form. */
function appearance(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  rect: mupdf.Rect,
  wrapped: string,
  padding: number,
  metrics: TextMetrics,
) {
  const object = a.getObject(),
    contents = a.getContents(),
    background = a.getColor();
  const border = object.get("BS");
  let decoration: mupdf.PDFObject | undefined;
  if (a.getBorderWidth() > 0 || a.getOpacity() !== 1) {
    // Let MuPDF paint imported borders, dashes and opacity on the outer rectangle.
    a.setRect(rect);
    a.setContents("");
    a.update();
    decoration = object.get("AP", "N");
    object.put("AP", doc.newDictionary());
    object.put("BS", { W: 0 });
  }
  a.setRect([
    rect[0] + padding,
    rect[1] + padding,
    rect[2] - padding,
    rect[3] - padding,
  ]);
  a.setColor([]);
  let source: mupdf.PDFObject;
  if (metrics.explicit) {
    source = glyphForm(doc, a, wrapped.split("\n"), metrics.explicit);
  } else {
    a.setContents(wrapped);
    a.update();
    source = object.get("AP", "N");
  }
  if (!source.isStream())
    throw new Error("Die Textdarstellung konnte nicht erzeugt werden.");
  if (decoration) {
    if (border.isNull()) object.delete("BS");
    else object.put("BS", border);
  }
  a.setRect(rect);
  a.setContents(contents);
  a.setColor(background);
  const rawRect = [0, 1, 2, 3].map((i) =>
    object.get("Rect", i).asNumber(),
  ) as mupdf.Rect;
  const [x0, y0, x1, y1] = rawRect;
  const paint = decoration
    ? "/Box Do\n"
    : background.length
      ? `${background.join(" ")} ${background.length === 1 ? "g" : background.length === 4 ? "k" : "rg"}\n${x0} ${y0} ${x1 - x0} ${y1 - y0} re f\n`
      : "";
  // Detach first: setAppearance may otherwise replace the source stream itself.
  object.put("AP", doc.newDictionary());
  a.setAppearance(
    null,
    null,
    mupdf.Matrix.identity,
    rawRect,
    {
      XObject: { Text: source, ...(decoration ? { Box: decoration } : {}) },
      ...(metrics.imported
        ? { Font: { [metrics.imported.key]: metrics.imported.resource } }
        : {}),
    },
    `q\n${paint}/Text Do\nQ\n`,
  );
  a.update();
}

/** Imported fields keep their chosen rectangle when editing the text or style. */
export function updateFixedFreeText(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
) {
  const original = a.getContents();
  const imported: ImportedFont | undefined = importedFreeTextFont(doc, a, page);
  // Two foreign annotations may point at the same normal appearance.
  if (!imported) a.getObject().delete("AP");
  if (!original || (!imported && /^[ -~\r\n]*$/.test(original))) {
    a.update();
    return;
  }
  if (!imported && normalized(original) === original) {
    // Preserve the producer's fixed-field layout when native regeneration already
    // represents the text. Some MuPDF encodings substitute a dot for valid symbols.
    a.update();
    if (coversText(glyphMetrics(a), original)) return;
  }
  const rect = a.getRect();
  const metrics = measureFreeText(doc, a, page, imported);
  const rotation = pageToText(a, page);
  const bounds = mupdf.Rect.transform(rect, rotation);
  const [a0, a1] = page.getTransform();
  metrics.padding = a.getBorderWidth() * Math.hypot(a0, a1);
  const lines = wrapAtWidth(metrics, bounds[2] - bounds[0]);
  appearance(doc, a, rect, lines.join("\n"), metrics.padding, metrics);
}

/** Size in visible page points; no CSS pixels or zoom state enter this path. */
export function sizeFreeText(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
  anchor: mupdf.Point,
) {
  const text = a.getContents();
  if (!text.trim())
    throw new Error("Bitte einen Text für den Textkommentar eingeben.");
  const metrics = measureFreeText(doc, a, page);
  const { size, widths, padding } = metrics;
  const bounds = page.getBounds();
  const usableWidth = bounds[2] - bounds[0] - 2 * PAGE_MARGIN;
  const usableHeight = bounds[3] - bounds[1] - 2 * PAGE_MARGIN;
  const maxContentWidth = Math.min(
    MAX_TEXT_WIDTH,
    usableWidth - 2 * padding - 1,
  );
  if (maxContentWidth <= 0)
    throw new Error("Die Seite ist für einen Textkommentar zu klein.");
  const { lines, advance } = measuredLines(text, size, widths, maxContentWidth);
  const contentWidth = Math.max(
    size,
    ...lines.map((line) => [...line].reduce((sum, c) => sum + advance(c), 0)),
  );
  const width = Math.min(usableWidth, contentWidth + 2 * padding + 1);
  // Native FreeText starts at .8em and advances baselines by 1.2em. Use
  // actual font ascender/descender quads so even large text fits its box.
  const layout = layoutAtWidth(a, metrics, pageToText(a, page), width);
  const height = layout.height;
  if (height > usableHeight)
    throw new Error(
      "Der Text passt mit dieser Schriftgröße nicht vollständig auf die Seite. Bitte kürzen oder eine kleinere Schriftgröße wählen.",
    );
  const x = Math.max(
    bounds[0] + PAGE_MARGIN,
    Math.min(anchor[0], bounds[2] - PAGE_MARGIN - width),
  );
  const y = Math.max(
    bounds[1] + PAGE_MARGIN,
    Math.min(anchor[1], bounds[3] - PAGE_MARGIN - height),
  );
  markAutoFreeText(a, true);
  appearance(
    doc,
    a,
    [x, y, x + width, y + height],
    layout.lines.join("\n"),
    padding,
    metrics,
  );
}

/** Keep hard wrapping/padding on move, paste and style edits after reopening. */
export function updateAutoFreeText(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
  reflow = false,
) {
  const metrics = measureFreeText(doc, a, page);
  const rotation = pageToText(a, page);
  const rect = mupdf.Rect.transform(a.getRect(), rotation);
  const width = rect[2] - rect[0];
  const preferred = preferredTextHeight(a);
  const layout =
    reflow && preferred !== undefined
      ? layoutAtWidth(a, metrics, rotation, width)
      : undefined;
  if (layout && preferred !== undefined) {
    const bounds = mupdf.Rect.transform(page.getBounds(), rotation);
    const height = Math.max(preferred, layout.height);
    if (height > bounds[3] - bounds[1])
      throw new Error(
        "Der Text passt bei dieser Feldbreite nicht auf die Seite. Bitte das Feld verbreitern oder die Schrift verkleinern.",
      );
    rect[1] = Math.max(bounds[1], Math.min(rect[1], bounds[3] - height));
    rect[3] = rect[1] + height;
  }
  appearance(
    doc,
    a,
    mupdf.Rect.transform(rect, mupdf.Matrix.invert(rotation)),
    (layout?.lines ?? wrapAtWidth(metrics, width)).join("\n"),
    metrics.padding,
    metrics,
  );
}

/** Lay out against the fixed opposite corner in the writing direction of the annotation. */
export function resizeFreeText(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  page: mupdf.PDFPage,
  drag: FreeTextDrag,
  metrics = measureFreeText(doc, a, page),
) {
  const pageMatrix = page.getTransform();
  const rotation = pageToText(a, page);
  const pdfToText = mupdf.Matrix.concat(pageMatrix, rotation);
  const corners = rectCorners(
    mupdf.Rect.transform(a.getRect(), mupdf.Matrix.invert(pageMatrix)),
  );
  const anchor = transform(corners[(drag.corner + 2) % 4], pdfToText);
  const start = transform(corners[drag.corner], pdfToText);
  const pointer = transform(
    {
      x: corners[drag.corner].x + drag.offset.x,
      y: corners[drag.corner].y + drag.offset.y,
    },
    pdfToText,
  );
  const sx = Math.sign(start.x - anchor.x),
    sy = Math.sign(start.y - anchor.y);
  const pageBounds = mupdf.Rect.transform(page.getBounds(), rotation);
  if (
    anchor.x < pageBounds[0] - 0.001 ||
    anchor.x > pageBounds[2] + 0.001 ||
    anchor.y < pageBounds[1] - 0.001 ||
    anchor.y > pageBounds[3] + 0.001
  )
    throw new Error(
      "Die gegenüberliegende Ecke liegt außerhalb der Seite. Bitte das Textfeld zuerst auf die Seite verschieben.",
    );
  const maxWidth = sx > 0 ? pageBounds[2] - anchor.x : anchor.x - pageBounds[0];
  const maxHeight =
    sy > 0 ? pageBounds[3] - anchor.y : anchor.y - pageBounds[1];
  const minWidth =
    2 * metrics.padding +
    1 +
    Math.max(0, ...Array.from(metrics.widths.values())) * metrics.size;
  const noRoom = () =>
    new Error("An dieser Ecke reicht der Platz für den ganzen Text nicht aus.");
  if (maxWidth < minWidth || maxHeight <= 0) throw noRoom();
  let width = Math.min(
    maxWidth,
    Math.max(minWidth, sx * (pointer.x - anchor.x)),
  );
  let layout = layoutAtWidth(a, metrics, rotation, width);
  if (layout.height > maxHeight + 0.001) {
    // Find the narrowest width whose wrapped lines still fit towards this page edge.
    let low = minWidth,
      high = maxWidth;
    layout = layoutAtWidth(a, metrics, rotation, high);
    if (layout.height > maxHeight + 0.001) throw noRoom();
    while (high - low > 0.01) {
      const middle = (low + high) / 2,
        candidate = layoutAtWidth(a, metrics, rotation, middle);
      if (candidate.height <= maxHeight) {
        high = middle;
        layout = candidate;
      } else low = middle;
    }
    width = high;
  }
  const preferred = Math.min(
    maxHeight,
    Math.max(
      0,
      Math.abs(pointer.y - start.y) < 0.001
        ? (preferredTextHeight(a) ??
            (isAutoFreeText(a) ? 0 : Math.abs(start.y - anchor.y)))
        : sy * (pointer.y - anchor.y),
    ),
  );
  const height = Math.max(preferred, layout.height);
  const x = anchor.x + sx * width,
    y = anchor.y + sy * height;
  const rect: mupdf.Rect = [
    Math.min(x, anchor.x),
    Math.min(y, anchor.y),
    Math.max(x, anchor.x),
    Math.max(y, anchor.y),
  ];
  const result = mupdf.Rect.transform(rect, mupdf.Matrix.invert(rotation));
  markAutoFreeText(a, true);
  a.getObject().put(HEIGHT_KEY, preferred);
  appearance(doc, a, result, layout.lines.join("\n"), metrics.padding, metrics);
  return a.getRect();
}
