import type { Quad, StructuredText } from "mupdf";
import type { TextMatch } from "./types";

export const searchBatchSize = 200;
export const normalizeSearchText = (text: string) =>
  text.trim().replace(/\s+/gu, " ");

function glyphCount(text: string) {
  let count = 0;
  for (const char of text) if (char !== " ") count++;
  return count;
}

export function findTextMatches(
  source: string,
  query: string,
  offset: number,
  limit: number,
) {
  const textMatches: TextMatch[] = [];
  const needle = normalizeSearchText(query);
  if (!needle) return { textMatches };
  const pattern = new RegExp(
    needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "giu",
  );
  pattern.lastIndex = offset;
  let previous = offset;
  let glyph = glyphCount(source.slice(0, offset));
  for (const match of source.matchAll(pattern)) {
    const index = match.index;
    if (textMatches.length >= limit) return { textMatches, nextOffset: index };
    // Native line/block separators and PDF spaces both become a single space.
    // Non-space Unicode character positions also identify the original glyphs.
    const start = glyph + glyphCount(source.slice(previous, index));
    glyph = start + glyphCount(match[0]);
    previous = index + match[0].length;
    const context = 32;
    textMatches.push({
      start,
      end: glyph,
      before:
        (index > context ? "…" : "") +
        source.slice(Math.max(0, index - context), index),
      text: match[0],
      after:
        source.slice(previous, previous + context) +
        (previous + context < source.length ? "…" : ""),
    });
  }
  return { textMatches };
}

export function locateTextMatch(
  text: StructuredText,
  start: number,
  end: number,
): Quad[] {
  const quads: Quad[] = [];
  let glyph = 0;
  text.walk({
    onChar: (ch, _origin, font, _size, quad) => {
      font.destroy();
      if (ch.trim()) {
        if (glyph >= start && glyph < end) quads.push(quad);
        glyph++;
      } else if (glyph > start && glyph < end) {
        quads.push(quad);
      }
    },
  });
  return quads;
}
