import { test, expect, type Page } from "@playwright/test";
import { orderForm } from "../formFixture";
import { readFile } from "node:fs/promises";
import * as m from "mupdf";

async function open(page: Page, rotation: 0 | 90 = 0) {
  await page.goto("");
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles({
    name: "Formular.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(orderForm(rotation)),
  });
  await expect(page.getByLabel("Name", { exact: true }).first()).toHaveValue(
    "Meyer",
  );
}
test("AcroForm typing, tab order, linked widgets, undo/redo, choices and direct save", async ({
  page,
}) => {
  await open(page);
  const names = page.getByLabel("Name", { exact: true });
  const name = names.first(),
    address = page.getByLabel("Adresse", { exact: true });
  await name.click();
  await name.selectText();
  await page.keyboard.type("A B");
  await page.keyboard.press("Home");
  await page.keyboard.press("Delete");
  await expect(name).toHaveValue(" B");
  await name.fill("Zürich");
  await page.keyboard.press("Tab");
  await expect(address).toBeFocused();
  await expect(names.last()).toHaveValue("Zürich");
  await page.keyboard.press("Shift+Tab");
  await expect(name).toBeFocused();
  await expect(page.locator("footer .edit-status")).toContainText(
    "Ungesicherte",
  );
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(name).toHaveValue("Meyer");
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(name).toHaveValue("Zürich");
  await page.getByLabel("Versand", { exact: true }).check();
  await page.getByLabel("Farbe · Rot", { exact: true }).check();
  await page.getByLabel("Farbe · Blau", { exact: true }).check();
  await expect(
    page.getByLabel("Farbe · Rot", { exact: true }),
  ).not.toBeChecked();
  await page.getByLabel("Format", { exact: true }).selectOption("b");
  await page.getByLabel("Material", { exact: true }).selectOption("Stahl");
  await expect(page.getByTitle(/Schreibgeschütztes Feld/)).toHaveCount(1);
  await address.fill("Bär\nÖl");
  const pending = page.waitForEvent("download");
  await address.press("Control+s");
  const download = await pending;
  await download.saveAs("artifacts/browser-order.pdf");
  const saved = new m.PDFDocument(
    new Uint8Array(await readFile("artifacts/browser-order.pdf")),
  );
  try {
    const p = saved.loadPage(0);
    expect(p.getWidgets().map((w) => w.getValue())).toEqual([
      "Zürich",
      "Bär\nÖl",
      "Ja",
      "Blau",
      "Blau",
      "b",
      "Stahl",
      "123",
      "",
    ]);
    expect(p.getAnnotations()).toHaveLength(1);
    p.destroy();
  } finally {
    saved.destroy();
  }
  await page.reload();
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/browser-order.pdf");
  await expect(address).toHaveValue("Bär\nÖl");
  await expect(names.last()).toHaveValue("Zürich");
  await expect(page.getByLabel("Format", { exact: true })).toHaveValue("b");
  await name.fill("Basel");
  await expect(names.last()).toHaveValue("Basel");
});
test.describe("touch form", () => {
  test.use({ hasTouch: true });
  test("AcroForm widgets track a rotated cropped page after zoom and scrolling", async ({
    page,
  }) => {
    await open(page, 90);
    const names = page.getByLabel("Name", { exact: true });
    await page.mouse.move(630, 420);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -115);
    await page.keyboard.up("Control");
    await names.first().tap();
    await expect(names.first()).toBeFocused();
    await names.first().fill("123456789012345");
    await expect(names.first()).toHaveValue("12345678901234");
    await page.mouse.wheel(0, 940);
    await names.last().tap();
    await expect(names.last()).toBeFocused();
    await names.last().fill("");
    await expect(names.first()).toHaveValue("");
  });
});
