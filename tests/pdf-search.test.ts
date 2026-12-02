import * as mupdf from "mupdf";
import { describe, expect, it } from "vitest";
import {
  findTextMatches,
  normalizeSearchText,
  searchBatchSize,
} from "../src/adapters/pdf/search";
import { TileRasterizer } from "../src/adapters/pdf/raster";
import { pageInfos } from "../src/adapters/pdf/pages";
import { edge } from "../src/adapters/pdf/text";
import { transform } from "../src/core/viewport";
import { pdfTextFixture } from "./pdfTextFixture";

describe("PDF text search", () => {
  for (const rotation of [0, 90, 180, 270] as const) {
    it(`locates repeated and cross-line text inside the CropBox at ${rotation}°`, () => {
      const doc = new mupdf.PDFDocument(
        pdfTextFixture(rotation, ["Öl + Öl", "prüfen"]),
      );
      const raster = new TileRasterizer(doc);
      try {
        const [info, blank] = pageInfos(doc);
        const text = raster.searchableText(0, info);
        expect(text).toBe("Öl + Öl prüfen");
        expect(raster.searchableText(1, blank)).toBe("");
        const find = (query: string) =>
          findTextMatches(text, query, 0, searchBatchSize).textMatches;
        expect(find("ÖL")).toHaveLength(2);
        expect(find("+")[0].text).toBe("+");
        expect(find("  ")).toHaveLength(0);
        const [hit] = find("öl   PRÜFEN");
        expect(hit).toMatchObject({
          before: "Öl + ",
          text: "Öl prüfen",
          after: "",
        });
        const page = raster.pageText(0, info);
        const quads = page.locateMatch(hit.start, hit.end);
        expect(quads).toHaveLength(8);
        const first = edge(quads[0], false);
        const expected = transform(
          { x: 20 + 40 + 5 * 12, y: 430 - 73.85 },
          info.pdfToPage,
        );
        expect(first[0]).toBeCloseTo(expected.x, 1);
        expect(first[1]).toBeCloseTo(expected.y, 1);
        expect(quads.at(-1)).not.toEqual(quads[0]);
      } finally {
        raster.clear();
        doc.destroy();
      }
    });
  }
  it("resumes a dense page exactly, preserving literal punctuation and Unicode offsets", () => {
    const source = normalizeSearchText("😀  " + "a.b[1]  ".repeat(515));
    const matches = [];
    let offset: number | undefined = 0;
    do {
      const batch = findTextMatches(source, "A.B[1]", offset, searchBatchSize);
      matches.push(...batch.textMatches);
      offset = batch.nextOffset;
    } while (offset !== undefined);
    expect(matches).toHaveLength(515);
    expect(matches.map((hit) => hit.start)).toEqual(
      Array.from({ length: 515 }, (_, i) => 1 + 6 * i),
    );
  });
});
