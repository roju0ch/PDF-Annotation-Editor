import { expect, test, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import * as m from "mupdf";
import { ocrFixture } from "../ocrFixture";
import { menu, viewAction } from "./menus";

const input = "artifacts/ocr-scan.pdf";
const undo = (page: Page) =>
  page.getByRole("button", { name: "Rückgängig", exact: true });
const accept = (page: Page) =>
  page.getByRole("button", { name: "Text übernehmen" });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Text erkennen (OCR)" });

test.beforeAll(async () => {
  await writeFile(input, ocrFixture());
});

async function open(page: Page, file = input) {
  await page.goto("");
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles(file);
  await expect(page.getByLabel("PDF-Seite 1", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
}

async function start(page: Page) {
  await menu(page, "view");
  await page.locator("#print-document + #ocr-page").click();
  await expect(dialog(page)).toBeVisible();
}

test("offline German OCR on a rotated scan refreshes search, selection, undo, save and reopen", async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: "http://127.0.0.1:4173",
    });
  await open(page);
  const query = page.getByRole("combobox", { name: "Suchbegriff" });
  const hits = page.getByRole("option");
  await page.keyboard.press("Control+f");
  await query.fill("Prüfbericht");
  await expect(page.getByText("Keine Treffer", { exact: true })).toBeVisible();
  const requests: string[] = [];
  await context.route(/^https?:/, async (route) => {
    requests.push(route.request().url());
    await route.abort();
  });
  await start(page);
  const result = page.getByRole("region", { name: "Erkannter Text" });
  await expect(result).toHaveText("Prüfbericht Straße", { timeout: 15000 });
  await page.screenshot({
    path: "artifacts/ocr-review-" + browserName + ".png",
  });
  await accept(page).click();
  await expect(page.locator("footer .edit-status")).toContainText(
    "Ungesicherte Änderungen",
  );
  await expect(hits).toHaveCount(1);
  await hits.first().click();
  const sheet = page.getByTestId("page-0");
  const marked = sheet.locator(".pdf-search-highlight polygon");
  await expect(marked).toHaveCount("Prüfbericht".length);
  const box = (await sheet.boundingBox())!;
  const startPoint = (await marked.first().boundingBox())!;
  expect(
    Math.abs(((startPoint.x - box.x) * 400) / box.width - 54),
  ).toBeLessThan(4);
  expect(
    Math.abs(((startPoint.y - box.y) * 500) / box.height - 134),
  ).toBeLessThan(4);
  await page.screenshot({
    path: "artifacts/ocr-search-" + browserName + ".png",
  });
  await undo(page).click();
  await expect(marked).toHaveCount(0);
  await expect(page.getByText("Keine Treffer", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(hits).toHaveCount(1);
  await query.press("Escape");
  await page
    .getByRole("button", { name: "Text auswählen", exact: true })
    .click();
  const b = (await sheet.boundingBox())!;
  await page.mouse.dblclick(
    b.x + (b.width * 95) / 400,
    b.y + (b.height * 145) / 500,
  );
  await expect(sheet.locator(".pdf-text-highlight polygon")).toHaveCount(1);
  if (browserName === "chromium") {
    await page.keyboard.press("Control+c");
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toBe("Prüfbericht");
  }
  await undo(page).click();
  await expect(sheet.locator(".pdf-text-highlight")).toHaveCount(0);
  await expect(page.locator("footer")).toContainText("kein auslesbarer Text");
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(page.locator("footer")).not.toContainText(
    "kein auslesbarer Text",
  );
  await start(page);
  await expect(dialog(page)).toContainText("bereits Text");
  await dialog(page).getByText("Schließen").click();
  expect(requests).toEqual([]);
  await context.unrouteAll();
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "PDF herunterladen", exact: true })
    .click();
  const output = "artifacts/ocr-saved-" + browserName + ".pdf";
  await (await download).saveAs(output);
  const saved = new m.PDFDocument(await readFile(output));
  try {
    const first = saved.loadPage(0);
    expect(first.getAnnotations()[0].getContents()).toBe("Kommentar");
    expect(
      first.toDisplayList(false).toStructuredText("").asText().trim(),
    ).toBe("Prüfbericht Straße");
    expect(
      saved
        .loadPage(1)
        .toDisplayList(false)
        .toStructuredText("")
        .asText()
        .trim(),
    ).toBe("");
    first.destroy();
  } finally {
    saved.destroy();
  }
  const reopened = await context.newPage();
  await open(reopened, output);
  await reopened.keyboard.press("Control+f");
  await reopened.getByRole("combobox", { name: "Suchbegriff" }).fill("Straße");
  await expect(reopened.getByRole("option")).toHaveCount(1);
  await start(reopened);
  await expect(dialog(reopened)).toContainText("bereits Text");
  await reopened.keyboard.press("Escape");
  await expect(undo(reopened)).toBeDisabled();
});

test("cancel during recognition or discard the result on an A0 plan without changing the PDF", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await viewAction(page, "Nächste Seite");
  await start(page);
  await expect(dialog(page)).toContainText("Seite 2");
  await expect(page.getByRole("progressbar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(undo(page)).toBeDisabled();
  await start(page);
  await expect(
    page.getByRole("region", { name: "Erkannter Text" }),
  ).toContainText("Prüfbericht", { timeout: 15000 });
  await dialog(page).getByRole("button", { name: "Abbrechen" }).click();
  await expect(undo(page)).toBeDisabled();
  await expect(page.locator("footer")).not.toContainText("Ungesicherte");
});

test("OCR failure keeps the editor usable and a printable encrypted PDF stays protected", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (
      message,
      options?: StructuredSerializeOptions | Transferable[],
    ) {
      if (message.pixels && message.scale && !message.type) {
        this.dispatchEvent(new ErrorEvent("error"));
        return;
      }
      post.call(
        this,
        message,
        Array.isArray(options) ? { transfer: options } : options,
      );
    };
  });
  await open(page);
  await start(page);
  await expect(dialog(page)).toContainText("fehlgeschlagen");
  await page.keyboard.press("Escape");
  await expect(undo(page)).toBeDisabled();
  const doc = new m.PDFDocument(ocrFixture());
  const encrypted = doc.saveToBuffer(
    "encrypt=aes-256,owner-password=synthetic,permissions=4",
  );
  try {
    await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles({
      name: "geschützt.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(encrypted.asUint8Array()),
    });
    await expect(page.locator(".filename")).toHaveText("geschützt.pdf");
    await menu(page, "view");
    await expect(page.locator("#print-document")).toBeEnabled();
    await expect(page.locator("#ocr-page")).toBeDisabled();
  } finally {
    encrypted.destroy();
    doc.destroy();
  }
});
