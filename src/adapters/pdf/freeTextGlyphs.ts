import * as mupdf from "mupdf";
import diameterFont from "./fonts/diameter.json" with { type: "json" };

/** Native FreeText's simple encoding replaces some valid glyphs with a middle
 * dot. Use explicit glyph IDs only when the generated appearance loses text. */
export type Glyph = { font: mupdf.Font; id: number; width: number };
const builtins = new Map<string, mupdf.Font>();
function builtin(name: string) {
  let font = builtins.get(name);
  if (!font) {
    font = new mupdf.Font(name);
    builtins.set(name, font);
  }
  return font;
}
let symbols: mupdf.Font | undefined;
function diameter() {
  return (symbols ??= new mupdf.Font(
    "PDFTechnicalSymbols-Regular",
    Uint8Array.from(atob(diameterFont), (c) => c.charCodeAt(0)),
  ));
}

export function explicitGlyphs(
  text: string,
  fontName: string,
  observed: Map<string, Glyph>,
  imported?: mupdf.Font,
  previous?: Map<string, Glyph>,
) {
  const base =
    imported ??
    builtin(
      (
        {
          TiRo: "Times-Roman",
          Cour: "Courier",
          Symb: "Symbol",
          ZaDb: "ZapfDingbats",
        } as Record<string, string>
      )[fontName] ?? "Helvetica",
    );
  const glyphs = new Map<string, Glyph>();
  for (const c of new Set(text)) {
    if (c === "\n") continue;
    let font = base;
    let id = font.encodeCharacter(c.codePointAt(0)!);
    if (!id) {
      const native = previous?.get(c) ?? observed.get(c);
      if (native) {
        glyphs.set(c, native);
        continue;
      }
      if (c === "⌀") {
        font = diameter();
        id = font.encodeCharacter(0x2300);
      } else if (
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}]/u.test(
          c,
        )
      ) {
        font = builtin("zh-Hans");
        id = font.encodeCharacter(c.codePointAt(0)!);
      }
    }
    if (!id)
      throw new Error(
        `Das Zeichen „${c}“ (U+${c.codePointAt(0)!.toString(16).toUpperCase()}) wird von den verfügbaren PDF-Schriften nicht unterstützt.`,
      );
    glyphs.set(c, { font, id, width: font.advanceGlyph(id) });
  }
  return glyphs;
}

export function glyphSample(glyphs: Map<string, Glyph>, size: number) {
  const list = new mupdf.DisplayList([
    0,
    0,
    (glyphs.size + 1) * size * 4,
    4 * size,
  ]);
  const device = new mupdf.DisplayListDevice(list),
    sample = new mupdf.Text();
  try {
    let x = 0;
    for (const [c, { font, id, width }] of glyphs) {
      sample.showGlyph(
        font,
        [size, 0, 0, -size, x, 2 * size],
        id,
        c.codePointAt(0)!,
      );
      x += Math.max(size, width * size);
    }
    device.fillText(
      sample,
      mupdf.Matrix.identity,
      mupdf.ColorSpace.DeviceGray,
      [0],
      1,
    );
    device.close();
    return list;
  } finally {
    sample.destroy();
    device.destroy();
  }
}

/** The same font, glyph ID and advance drive wrapping and the saved native form.
 * Its coordinate space matches MuPDF's normal, padded FreeText appearance. */
export function glyphForm(
  doc: mupdf.PDFDocument,
  a: mupdf.PDFAnnotation,
  lines: string[],
  glyphs: Map<string, Glyph>,
) {
  const object = a.getObject();
  const bounds = Array.from({ length: 4 }, (_, i) =>
    object.get("Rect", i).asNumber(),
  ) as mupdf.Rect;
  const rotation = mupdf.Matrix.rotate(object.get("Rotate").asNumber());
  const [x0, , x1, y1] = mupdf.Rect.transform(
    bounds,
    mupdf.Matrix.invert(rotation),
  );
  const { size: fontSize, color } = a.getDefaultAppearance();
  const size = fontSize || 12;
  const align = a.getQuadding() / 2;
  const fonts = doc.newDictionary();
  const names = new Map<mupdf.Font, string>();
  const opacity = a.getOpacity();
  // PDF real numbers have decimal syntax only (no exponential notation).
  const decimal = (n: number) => n.toFixed(6);
  const commands = [
    `q ${rotation.map(decimal).join(" ")} cm`,
    ...(opacity !== 1 ? ["/Opacity gs"] : []),
    `${(color.length ? color : [0]).map(decimal).join(" ")} ${color.length === 4 ? "k" : color.length === 3 ? "rg" : "g"}`,
    "BT",
  ];
  for (const [i, line] of lines.entries()) {
    if (!line) continue;
    const letters = Array.from(line, (c) => glyphs.get(c)!);
    const width = letters.reduce((sum, g) => sum + g.width * size, 0);
    let x = x0 + align * (x1 - x0 - width);
    const y = y1 - size * (0.8 + i * 1.2);
    for (let j = 0; j < letters.length;) {
      const font = letters[j].font;
      let name = names.get(font);
      if (!name) {
        name = "F" + names.size;
        names.set(font, name);
        fonts.put(name, doc.addFont(font));
      }
      commands.push(
        `/${name} ${decimal(size)} Tf 1 0 0 1 ${decimal(x)} ${decimal(y)} Tm`,
      );
      let codes = "";
      do {
        const glyph = letters[j++];
        codes += glyph.id.toString(16).padStart(4, "0");
        x += glyph.width * size;
      } while (j < letters.length && letters[j].font === font);
      commands.push(`<${codes}> Tj`);
    }
  }
  commands.push("ET Q");
  return doc.addStream(commands.join("\n"), {
    Type: "XObject",
    Subtype: "Form",
    BBox: bounds,
    Resources: {
      Font: fonts,
      ...(opacity !== 1 ? { ExtGState: { Opacity: { ca: opacity } } } : {}),
    },
  });
}
