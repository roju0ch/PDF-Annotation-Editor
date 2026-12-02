import { expect, test, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { mkdir, writeFile } from "node:fs/promises";
import { pdfTextFixture } from "../pdfTextFixture";
import { viewOption } from "./menus";

const fixture = "artifacts/pdf-search.pdf";
test.beforeAll(async () => {
  await mkdir("artifacts", { recursive: true });
  const doc = new mupdf.PDFDocument(
    pdfTextFixture(0, ["Plan A und PLAN B", "Grundriss"]),
  );
  const other = new mupdf.PDFDocument(pdfTextFixture(90, ["Lageplan C"]));
  try {
    doc.graftPage(-1, other, 0);
    const bytes = doc.saveToBuffer("");
    try {
      await writeFile(fixture, bytes.asUint8Array());
    } finally {
      bytes.destroy();
    }
  } finally {
    other.destroy();
    doc.destroy();
  }
});
async function open(page: Page) {
  await page.goto("");
  await expect(
    page.getByRole("button", { name: "PDF durchsuchen" }),
  ).toBeDisabled();
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles(fixture);
  await expect(page.getByLabel("PDF-Seite 1", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
}
for (const mode of ["continuous", "single"]) {
  test(`live results, pointer and keyboard reveal exact matches in ${mode} view`, async ({
    page,
    browserName,
  }) => {
    if (mode === "single")
      await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    if (mode === "single") await viewOption(page, "Ansicht", mode);
    const button = page.getByRole("button", { name: "PDF durchsuchen" });
    if (mode === "single") await button.click();
    else await page.keyboard.press("Control+f");
    const field = page.getByRole("combobox", { name: "Suchbegriff" });
    await expect(field).toBeFocused();
    const panel = page.getByRole("complementary", { name: "PDF durchsuchen" });
    const options = panel.getByRole("option");
    await field.fill("plan");
    await expect(options).toHaveCount(3);
    await expect(options.locator("mark")).toHaveText(["Plan", "PLAN", "plan"]);
    await expect(options.last()).toContainText("Seite 3");
    const marks = (i: number) =>
      page.getByTestId(`page-${i}`).locator(".pdf-search-highlight polygon");
    await field.press("ArrowDown");
    await expect(marks(0)).toHaveCount(4);
    const first = await marks(0).first().getAttribute("points");
    await field.press("ArrowDown");
    await expect(marks(0).first()).not.toHaveAttribute("points", first!);
    await options.last().click();
    await expect(marks(2)).toHaveCount(4);
    const region = (await page.getByTestId("viewport").boundingBox())!;
    const sheet = (await page.getByTestId("page-2").boundingBox())!;
    const scale = sheet.width / 400;
    const a = (await marks(2).first().boundingBox())!;
    const b = (await marks(2).last().boundingBox())!;
    // "plan" starts four Courier glyphs into the 90°-rotated line.
    expect(Math.abs(a.y - (sheet.y + (40 + 4 * 12) * scale))).toBeLessThan(1);
    expect(
      Math.abs((a.y + b.y + b.height) / 2 - (region.y + region.height / 2)),
    ).toBeLessThan(2);
    expect(
      Math.abs(a.x + a.width / 2 - (region.x + region.width / 2)),
    ).toBeLessThan(2);
    await expect(
      page.getByLabel("PDF-Seite 3", { exact: true }),
    ).toHaveAttribute("data-rendered", "true");
    await page.screenshot({
      path: `artifacts/pdf-search-${mode}-${browserName}.png`,
    });
    await field.press("ArrowUp");
    await expect(marks(0).first()).not.toHaveAttribute("points", first!);
    await expect(options.nth(1)).toHaveAttribute("aria-selected", "true");
    await field.fill("grundriss");
    await expect(options).toHaveCount(1);
    await expect(marks(0)).toHaveCount(0);
    await field.fill("Ohne Fundstelle");
    await expect(panel.getByRole("status")).toHaveText("Keine Treffer");
    await field.fill("");
    await expect(options).toHaveCount(0);
    await field.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId("viewport")).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Rückgängig", exact: true }),
    ).toBeDisabled();
  });
}

test("keyboard continues onto the next batch and page edits refresh the open search", async ({
  page,
}) => {
  await open(page);
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles({
    name: "Viele Treffer.pdf",
    mimeType: "application/pdf",
    buffer: pdfTextFixture(
      0,
      Array.from({ length: 21 }, () => "x ".repeat(10)),
    ),
  });
  await expect(page.locator("footer .filename")).toHaveText(
    "Viele Treffer.pdf",
  );
  await page.keyboard.press("Meta+f");
  const field = page.getByRole("combobox", { name: "Suchbegriff" });
  const options = page.getByRole("option");
  await field.fill("x");
  await expect(options).toHaveCount(200);
  await options.last().click();
  await field.press("ArrowDown");
  await expect(options).toHaveCount(210);
  await expect(options.nth(200)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".pdf-search-highlight polygon")).toHaveCount(1);
  await page.getByRole("button", { name: "Seitenübersicht" }).click();
  await page
    .getByRole("button", { name: "Seite nach hinten verschieben" })
    .click();
  await expect(page.locator(".pdf-search-highlight")).toHaveCount(0);
  await page.getByRole("button", { name: "Menü schließen" }).click();
  await expect(options.first()).toContainText("Seite 2");
  await page.getByRole("button", { name: "Weitere Treffer laden" }).click();
  await expect(options).toHaveCount(210);
  await options.last().click();
  await expect(
    page.getByTestId("page-1").locator(".pdf-search-highlight polygon"),
  ).toHaveCount(1);
});

test("late worker replies cannot restore old results or highlight a replacement PDF", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      message,
      options?: StructuredSerializeOptions | Transferable[],
    ) {
      if (
        (message.type === "search-text" && message.query === "plan") ||
        message.type === "locate-match"
      ) {
        const hold = (event: MessageEvent) => {
          if (event.data.id !== message.id) return;
          event.stopImmediatePropagation();
          this.removeEventListener("message", hold, true);
          document.body.dataset.heldReply = message.type;
          window.addEventListener(
            "release-search-reply",
            () => {
              this.dispatchEvent(
                new MessageEvent("message", { data: event.data }),
              );
            },
            { once: true },
          );
        };
        this.addEventListener("message", hold, true);
      }
      send.call(
        this,
        message,
        Array.isArray(options) ? { transfer: options } : options,
      );
    };
  });
  await open(page);
  await page.keyboard.press("Control+f");
  const field = page.getByRole("combobox", { name: "Suchbegriff" });
  await field.fill("plan");
  await expect(page.locator("body")).toHaveAttribute(
    "data-held-reply",
    "search-text",
  );
  await field.fill("grundriss");
  await expect(page.getByRole("option")).toHaveCount(1);
  const release = () =>
    page.evaluate(() =>
      window.dispatchEvent(new Event("release-search-reply")),
    );
  await release();
  await expect(page.getByRole("option").locator("mark")).toHaveText(
    "Grundriss",
  );
  await field.press("ArrowDown");
  await expect(page.locator("body")).toHaveAttribute(
    "data-held-reply",
    "locate-match",
  );
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles({
    name: "Ersatz.pdf",
    mimeType: "application/pdf",
    buffer: pdfTextFixture(),
  });
  await expect(page.locator("footer .filename")).toHaveText("Ersatz.pdf");
  await release();
  await expect(field).toHaveCount(0);
  await expect(page.locator(".pdf-search-highlight")).toHaveCount(0);
  await page.keyboard.press("Control+f");
  await expect(field).toHaveValue("");
  await expect(page.getByRole("option")).toHaveCount(0);
});
