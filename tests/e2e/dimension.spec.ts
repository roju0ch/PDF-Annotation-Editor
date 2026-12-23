import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as mupdf from "mupdf";
import { closeMenu, menu, viewAction } from "./menus";
import { compositedRaster } from "./compositedRaster";

async function open(page: Page, file = "artifacts/fixture.pdf") {
  await page.goto("");
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles(file);
  await expect(page.getByLabel("PDF-Seite 1", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
}
const dimensions = (page: Page) =>
  page.locator(".annotation-list button").filter({ hasText: "Bemassung" });
async function activate(page: Page) {
  await page.getByRole("button", { name: "Bemassung", exact: true }).click();
  await expect(page.locator(".dimension-status button").first()).toBeEnabled();
}
async function drag(page: Page, handle: number, dx: number, dy: number) {
  const box = (await page
    .getByTestId("dimension-handle-" + handle)
    .boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await expect(page.getByTestId("dimension-preview")).toBeVisible();
  await page.mouse.up();
}
test("calibrates 5.40 m, previews half at zoom and edits native measurements independently after reopening", async ({
  page,
}) => {
  test.setTimeout(60000);
  await open(page);
  const status = page.locator(".dimension-status");
  await activate(page);
  await menu(page, "tools");
  const ref = page.getByLabel("Referenzlänge");
  const calibrate = page.getByRole("button", {
    name: "Über zwei Punkte kalibrieren",
  });
  for (const bad of ["-1", "0", "5.4m"]) {
    await ref.fill(bad);
    await expect(calibrate).toBeDisabled();
  }
  await ref.fill("5,40");
  await calibrate.click();
  await expect(status).toContainText("Referenzanfang");
  const sheet = page.getByTestId("page-0");
  const box = (await sheet.boundingBox())!;
  const x = Math.round(box.x + 75),
    y = Math.round(box.y + 250);
  await page.mouse.click(x, y);
  await page.mouse.click(x, y);
  await expect(status).toContainText("Ungültige Referenz");
  await page.mouse.click(x + 400, y);
  await expect(status).toContainText("Ersten Messpunkt");
  await expect(status).not.toContainText("1:100");
  await expect(dimensions(page)).toHaveCount(0);
  await page.mouse.click(x, y);
  await page.mouse.move(x + 200, y);
  await expect(page.getByTestId("dimension-preview")).toContainText("2.70 m");
  await page.mouse.click(x + 200, y);
  await expect(status).toContainText("Masslinie platzieren");
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + 215, y + 15);
  await page.mouse.up({ button: "middle" });
  await expect(status).toContainText("Masslinie platzieren");
  await page.keyboard.press("Escape");
  await expect(dimensions(page)).toHaveCount(0);
  await activate(page);
  await page.mouse.click(x, y);
  await page.mouse.move(x + 200, y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -110);
  await page.keyboard.up("Control");
  await expect
    .poll(async () => (await sheet.boundingBox())!.width)
    .toBeGreaterThan(box.width * 1.1);
  await page.mouse.click(x + 200, y);
  await expect(status).toContainText("2.70 m");
  await page.mouse.click(x + 100, y - 70);
  await expect(dimensions(page)).toHaveText(["Bemassung2.70 m"]);
  await expect(page.getByTestId("dimension-preview")).toHaveCount(0);
  await menu(page, "tools");
  await page.getByLabel("Messrichtung").selectOption("vertical");
  await page
    .getByRole("combobox", { name: "Einheit", exact: true })
    .selectOption("cm");
  await page.getByLabel("Massstab", { exact: true }).fill("50");
  await page.locator(".scale-form button").click();
  await expect(status).toContainText("1:50");
  await page.mouse.click(x + 300, y + 40);
  await page.mouse.click(x + 310, y + 190);
  await page.mouse.click(x + 360, y + 120);
  await expect(dimensions(page)).toHaveCount(2);
  const other = await dimensions(page).nth(1).textContent();
  expect(other).toMatch(/cm$/);
  await page.keyboard.press("Escape");
  const path = "artifacts/plan-dimensions-browser.pdf";
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "PDF herunterladen", exact: true })
    .click();
  await (await pending).saveAs(path);
  const doc = new mupdf.PDFDocument(new Uint8Array(await readFile(path)));
  try {
    const annots = doc.findPage(0).get("Annots");
    expect(annots.length).toBe(4);
    expect(annots.get(2, "Contents").asString()).toBe("2.70 m");
    for (const i of [2, 3]) {
      expect(annots.get(i, "Subtype").asName()).toBe("Line");
      expect(annots.get(i, "AP", "N").isStream()).toBe(true);
    }
  } finally {
    doc.destroy();
  }
  await page.goto("about:blank");
  await open(page, path);
  await activate(page);
  await expect(status).toContainText("1:50");
  await page.keyboard.press("Escape");
  await expect(dimensions(page)).toHaveText(["Bemassung2.70 m", other!]);
  await expect
    .poll(
      async () =>
        (await compositedRaster(page, 0, { region: [0, 0, 300, 400] })).red,
    )
    .toBeGreaterThan(100);
  await menu(page, "annotations");
  await dimensions(page).first().click();
  await closeMenu(page);
  const handle = page.getByTestId("dimension-handle-2");
  await expect(handle).toBeVisible();
  await page.screenshot({ path: "artifacts/plan-dimensions-browser.png" });
  const before = (await handle.boundingBox())!;
  await drag(page, 2, 0, 30);
  await expect
    .poll(async () => (await handle.boundingBox())!.y)
    .toBeCloseTo(before.y + 30, 0);
  await expect(dimensions(page).first()).toContainText("2.70 m");
  await drag(page, 1, 55, 0);
  await expect(dimensions(page).first()).not.toContainText("2.70 m");
  const changed = await dimensions(page).first().textContent();
  await page.keyboard.press("Control+z");
  await expect(dimensions(page).first()).toContainText("2.70 m");
  await page.keyboard.press("Control+y");
  await expect(dimensions(page).first()).toHaveText(changed!);
  const mid = (await handle.boundingBox())!;
  await page.mouse.move(mid.x - 45, mid.y + 6);
  await page.mouse.down();
  await page.mouse.move(mid.x - 35, mid.y + 46, { steps: 3 });
  await page.mouse.up();
  await expect
    .poll(async () => (await handle.boundingBox())!.y)
    .toBeCloseTo(mid.y + 40, 0);
  await expect(dimensions(page).first()).toHaveText(changed!);
  await page.keyboard.press("Delete");
  await expect(dimensions(page)).toHaveText([other!]);
  await menu(page, "annotations");
  await dimensions(page).first().click();
  await page
    .getByRole("checkbox", { name: "Schweizer Architekturschreibweise" })
    .check();
  await page.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await expect(dimensions(page).first()).toHaveText(
    /^Bemassung1\.\d{2}[¹²³⁴⁵⁶⁷⁸⁹]?$/,
  );
  await closeMenu(page);
  await page.keyboard.press("Delete");
  await expect(dimensions(page)).toHaveCount(0);
});

async function calibrateChain(page: Page, direction: "parallel" | "vertical") {
  await activate(page);
  await menu(page, "tools");
  await page.getByLabel("Modus", { exact: true }).selectOption("chain");
  await page.getByLabel("Messrichtung").selectOption(direction);
  await page.getByLabel("Referenzlänge").fill("5.40");
  await page
    .getByRole("button", { name: "Über zwei Punkte kalibrieren" })
    .click();
}

const chainTitles = ["Bemassung1.20 m", "Bemassung1.80 m", "Bemassung2.40 m"];
test("collects projected positions, ignores hover on Enter and commits the whole chain once after zoom", async ({
  page,
}) => {
  await open(page);
  await calibrateChain(page, "parallel");
  const status = page.locator(".dimension-status");
  const sheet = page.getByTestId("page-0");
  const box = (await sheet.boundingBox())!;
  const x = Math.round(box.x + 60),
    y = Math.round(box.y + 310);
  const pick = (dx: number, dy = 0) => page.mouse.click(x + dx, y + dy);
  await pick(0);
  await pick(432);
  await expect(status).toContainText("Kette · Ersten Messpunkt");
  const done = page.getByRole("button", { name: "Fertig", exact: true });
  const preview = page.getByTestId("dimension-preview");
  await pick(96);
  await expect(done).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Mindestens zwei");
  await pick(240);
  await pick(96, 35);
  await expect(status).toContainText("bereits gesetzt");
  await expect(preview).toHaveText(["1.80 m"]);
  await pick(300);
  await page.keyboard.press("Backspace");
  await expect(preview).toHaveText(["1.80 m"]);
  await pick(0, 30);
  await page.mouse.move(x + 432, y - 20);
  await expect(preview).toHaveText(["1.20 m", "1.80 m", "2.40 m"]);
  await pick(432, -20);
  await page.mouse.move(x + 315, y - 80);
  await expect(preview).toHaveCount(4);
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Gemeinsame Masslinie platzieren");
  await expect(preview).toHaveCount(3);
  await expect(dimensions(page)).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(status).toContainText("4 Punkte");
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Gemeinsame Masslinie platzieren");
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -110);
  await page.keyboard.up("Control");
  await expect
    .poll(async () => (await sheet.boundingBox())!.width)
    .toBeGreaterThan(box.width * 1.1);
  await expect(preview).toHaveText(["1.20 m", "1.80 m", "2.40 m"]);
  await page.screenshot({ path: "artifacts/dimension-chain-preview.png" });
  await pick(315, -80);
  await expect(dimensions(page)).toHaveText(chainTitles);
  await page.keyboard.press("Control+z");
  await expect(dimensions(page)).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(dimensions(page)).toHaveText(chainTitles);
  await menu(page, "tools");
  await page.getByLabel("Massstab", { exact: true }).fill("50");
  await page.locator(".scale-form button").click();
  await expect(status).toContainText("1:50");
  await expect(dimensions(page)).toHaveText(chainTitles);
  await page.keyboard.press("Escape");
  const path = "artifacts/dimension-chain-browser.pdf";
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "PDF herunterladen", exact: true })
    .click();
  await (await download).saveAs(path);
  await page.goto("about:blank");
  await open(page, path);
  await expect(dimensions(page)).toHaveText(chainTitles);
  await menu(page, "annotations");
  await dimensions(page).nth(1).click();
  await closeMenu(page);
  await drag(page, 1, 36, 15);
  await expect(dimensions(page).nth(1)).not.toHaveText(chainTitles[1]);
  await page.keyboard.press("Delete");
  await expect(dimensions(page)).toHaveText([chainTitles[0], chainTitles[2]]);
});

test.describe("Touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("rejects duplicate vertical projections, removes the last pick and cancels before placement on a rotated page", async ({
    page,
  }) => {
    await open(page);
    await viewAction(page, "Nächste Seite");
    await calibrateChain(page, "vertical");
    const status = page.locator(".dimension-status");
    const sheet = (await page.getByTestId("page-1").boundingBox())!;
    const x = Math.round(sheet.x + 115),
      y = Math.round(sheet.y + 365);
    const tap = (dy: number, dx = 0) => page.touchscreen.tap(x + dx, y - dy);
    await tap(0);
    await tap(324);
    await expect(status).toContainText("Kette · Ersten Messpunkt");
    const done = page.getByRole("button", { name: "Fertig", exact: true });
    await tap(0);
    await tap(0, 25);
    await expect(done).toBeDisabled();
    await expect(status).toContainText("bereits gesetzt");
    await tap(180);
    await done.tap();
    await page.getByRole("button", { name: "Bemassung abbrechen" }).tap();
    await expect(dimensions(page)).toHaveCount(0);
    await activate(page);
    await tap(0);
    await tap(180, 12);
    await tap(324, -22);
    await tap(96);
    await page
      .getByRole("button", { name: "Letzten Punkt zurücknehmen" })
      .tap();
    await tap(72, 15);
    await expect(page.getByTestId("dimension-preview")).toHaveText([
      "1.20 m",
      "1.80 m",
      "2.40 m",
    ]);
    await expect(status).toContainText("4 Punkte");
    await page.screenshot({ path: "artifacts/dimension-chain-touch.png" });
    await done.tap();
    await expect(status).toContainText("Gemeinsame Masslinie platzieren");
    await tap(130, -65);
    await expect(dimensions(page)).toHaveText(chainTitles);
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(done).toBeInViewport({ ratio: 1 });
    expect(
      await status.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight,
      ),
    ).toBe(true);
  });
  test("uses only the active page scale on a rotated sheet and accepts three taps", async ({
    page,
  }) => {
    await open(page);
    await activate(page);
    await menu(page, "tools");
    await page.getByLabel("Massstab", { exact: true }).fill("20");
    await page.locator(".scale-form button").tap();
    const status = page.locator(".dimension-status");
    await expect(status).toContainText("1:20");
    await viewAction(page, "Nächste Seite");
    await expect(status).toContainText("1:100");
    await menu(page, "tools");
    await page.getByLabel("Messrichtung").selectOption("horizontal");
    await page.getByLabel("Referenzlänge").fill("5.40");
    await page
      .getByRole("button", { name: "Über zwei Punkte kalibrieren" })
      .tap();
    const sheet = (await page.getByTestId("page-1").boundingBox())!;
    const x = Math.round(sheet.x + 40),
      y = Math.round(sheet.y + 155);
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x + 260, y);
    await expect(status).toContainText("Ersten Messpunkt");
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x + 130, y + 30);
    await expect(status).toContainText("2.70 m");
    await page.touchscreen.tap(x + 60, y - 45);
    await expect(dimensions(page)).toHaveText(["Bemassung2.70 m"]);
    await page.screenshot({ path: "artifacts/plan-dimensions-touch.png" });
    await viewAction(page, "Vorherige Seite");
    await expect(status).toContainText("1:20");
  });
});
