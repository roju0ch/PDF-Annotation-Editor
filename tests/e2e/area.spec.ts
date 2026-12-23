import { expect, test, type Locator, type Page } from "@playwright/test";
import { closeMenu, menu, viewAction } from "./menus";
import { zoomWithWheel } from "./viewerInput";

async function open(page: Page, file = "artifacts/fixture.pdf") {
  await page.goto("");
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles(file);
  await expect(page.getByLabel("PDF-Seite 1", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
}

async function calibrate(page: Page, reference: string) {
  await page.getByRole("button", { name: "Bemassung", exact: true }).click();
  await expect(page.locator(".dimension-status button").first()).toBeEnabled();
  await menu(page, "tools");
  await page.getByLabel("Modus", { exact: true }).selectOption("area");
  await expect(page.getByLabel("Messrichtung")).toHaveCount(0);
  await page.getByLabel("Referenzlänge").fill(reference);
  await page
    .getByRole("button", { name: "Über zwei Punkte kalibrieren" })
    .click();
}

const areas = (page: Page) =>
  page.locator(".annotation-list button").filter({ hasText: "Fläche" });
async function center(locator: Locator) {
  const b = (await locator.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test("corrects a crossing, measures at zoom and edits the saved polygon after recalibration", async ({
  page,
}) => {
  test.setTimeout(60000);
  await open(page);
  await calibrate(page, "5,40");
  const status = page.locator(".dimension-status");
  const done = page.getByRole("button", { name: "Fertig", exact: true });
  const sheet = page.getByTestId("page-0");
  const box = (await sheet.boundingBox())!;
  const x = Math.round(box.x + 75),
    y = Math.round(box.y + 275);
  const pick = (dx: number, dy: number) => page.mouse.click(x + dx, y + dy);
  await pick(0, 0);
  await pick(360, 0);
  await expect(status).toContainText("Ersten Eckpunkt");
  await pick(0, 0);
  await pick(360, 0);
  await expect(done).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(status).toContainText("Mindestens drei");
  await pick(0, 180);
  await pick(360, 180);
  await expect(status).toContainText("kreuzen");
  await done.click();
  await expect(areas(page)).toHaveCount(0);
  await expect(page.getByTestId("area-vertex-3")).toBeVisible();
  await page
    .getByRole("button", { name: "Letzten Punkt zurücknehmen" })
    .click();
  await page.keyboard.press("Control+z");
  await pick(360, 180);
  await expect(status).toContainText("7.29 m²");
  await page.mouse.move(x, y + 180);
  await expect(page.getByTestId("area-preview")).toContainText("14.58 m²");
  await zoomWithWheel(page, -100);
  await expect
    .poll(async () => (await sheet.boundingBox())!.width)
    .toBeGreaterThan(box.width * 1.1);
  await pick(0, 180);
  await expect(status).toContainText("14.58 m²");
  await page.screenshot({ path: "artifacts/area-preview.png" });
  await page.mouse.move(x + 100, y + 160);
  await page.keyboard.press("Enter"); // Ignore the unconfirmed cursor position.
  await expect(areas(page)).toHaveText(["Fläche14.58 m²"]);
  await page.keyboard.press("Control+z");
  await expect(areas(page)).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(areas(page)).toHaveText(["Fläche14.58 m²"]);
  await menu(page, "tools");
  await page.getByLabel("Massstab", { exact: true }).fill("50");
  await page.locator(".scale-form button").click();
  await expect(status).toContainText("1:50");
  await page.keyboard.press("Escape");
  const path = "artifacts/area-browser.pdf";
  const download = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "PDF herunterladen", exact: true })
    .click();
  await (await download).saveAs(path);
  await page.goto("about:blank");
  await open(page, path);
  await expect(areas(page)).toHaveText(["Fläche14.58 m²"]);
  await menu(page, "annotations");
  await areas(page).click();
  await expect(page.locator(".properties")).toContainText("14.58 m²");
  await expect(page.getByLabel("Annotationsinhalt")).toHaveCount(0);
  await closeMenu(page);
  const label = page.getByTestId("area-label");
  const vertex = (i: number) => page.getByTestId("area-vertex-" + i);
  const start = await center(vertex(0)),
    end = await center(vertex(2));
  const drag = async (p: { x: number; y: number }, dx: number, dy: number) => {
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + dx, p.y + dy, { steps: 4 });
    await expect(page.getByTestId("area-preview")).toBeVisible();
    await page.mouse.up();
  };
  const before = await center(label);
  await drag(before, 20, -140);
  await expect
    .poll(async () => (await center(label)).y)
    .toBeCloseTo(before.y - 140, 0);
  await expect(areas(page)).toHaveText(["Fläche14.58 m²"]);
  expect(await center(vertex(0))).toEqual(start);
  await drag(start, 100, end.y - start.y + 35);
  await expect(page.locator("footer")).toContainText("kreuzen");
  expect(await center(vertex(0))).toEqual(start);
  await drag(await center(page.getByTestId("area-insert-0")), 0, 45);
  await expect(vertex(4)).toBeVisible();
  await expect(areas(page)).not.toHaveText(["Fläche14.58 m²"]);
  const inserted = await areas(page).textContent();
  await drag(await center(vertex(1)), 0, 24);
  await expect(areas(page)).not.toHaveText([inserted!]);
  await page.screenshot({ path: "artifacts/area-edit.png" });
  await vertex(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Eckpunkt entfernen" }).click();
  await expect(areas(page)).toHaveText(["Fläche14.58 m²"]);
  await expect(vertex(4)).toHaveCount(0);
  await drag({ x: start.x + 40, y: start.y + 60 }, 20, 36);
  await expect
    .poll(async () => (await center(vertex(0))).y)
    .toBeCloseTo(start.y + 36, 0);
  expect((await center(label)).y).toBeCloseTo(before.y - 140 + 36, 0);
  await page.keyboard.press("Control+c");
  await expect(page.locator("footer")).toContainText("kopiert");
  await page.mouse.move(start.x, start.y + 45);
  await page.keyboard.press("Control+v");
  await expect(areas(page)).toHaveText(["Fläche14.58 m²", "Fläche14.58 m²"]);
  await page.keyboard.press("Delete");
  await expect(areas(page)).toHaveText(["Fläche14.58 m²"]);
  await page.keyboard.press("Control+z");
  await expect(areas(page)).toHaveCount(2);
  await page.keyboard.press("Control+y");
  await expect(areas(page)).toHaveCount(1);
});

test.describe("Touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("cancels, closes an L at its start on a rotated page and edits by touch", async ({
    page,
    context,
    browserName,
  }) => {
    await open(page);
    await viewAction(page, "Nächste Seite");
    await calibrate(page, "4.00");
    const sheet = (await page.getByTestId("page-1").boundingBox())!;
    const x = Math.round(sheet.x + 45),
      y = Math.round(sheet.y + 115);
    const tap = (dx: number, dy: number) =>
      page.touchscreen.tap(x + dx, y + dy);
    const status = page.locator(".dimension-status");
    const done = page.getByRole("button", { name: "Fertig", exact: true });
    await tap(0, 0);
    await tap(240, 0);
    await expect(status).toContainText("Ersten Eckpunkt");
    await tap(0, 0);
    await tap(240, 0);
    await tap(240, 120);
    await page.getByRole("button", { name: "Bemassung abbrechen" }).tap();
    await expect(areas(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Bemassung", exact: true }).tap();
    await tap(0, 0);
    await tap(240, 0);
    await tap(240, 120);
    await tap(120, 120);
    await tap(120, 180);
    await tap(0, 180);
    await expect(status).toContainText("10.00 m²");
    await expect(done).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: "artifacts/area-touch.png" });
    await tap(3, 4);
    await expect(areas(page)).toHaveText(["Fläche10.00 m²"]);
    await tap(0, 0);
    await tap(0, 60);
    await tap(60, 60);
    await done.tap();
    await expect(areas(page)).toHaveText(["Fläche10.00 m²", "Fläche0.50 m²"]);
    await page.keyboard.press("Control+z");
    await expect(areas(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Bemassung abbrechen" }).tap();
    await tap(60, 80);
    await page.getByTestId("area-insert-0").tap();
    await expect(page.getByTestId("area-vertex-6")).toBeVisible();
    if (browserName !== "chromium") return;
    const session = await context.newCDPSession(page);
    const point = await center(page.getByTestId("area-vertex-1"));
    const touch = async (
      type: "touchStart" | "touchMove" | "touchEnd",
      dy = 0,
    ) =>
      session.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd" ? [] : [{ x: point.x, y: point.y + dy, id: 1 }],
      });
    await touch("touchStart");
    await touch("touchMove", 30);
    await expect(page.getByTestId("area-preview")).toContainText("9.00 m²");
    await touch("touchEnd");
    await expect(areas(page)).toHaveText(["Fläche9.00 m²"]);
    await touch("touchStart", 30);
    const remove = page.getByRole("menuitem", { name: "Eckpunkt entfernen" });
    await expect(remove).toBeVisible();
    await touch("touchEnd");
    await remove.tap();
    await expect(areas(page)).toHaveText(["Fläche10.00 m²"]);
  });

  test("keeps the controls usable on a narrow screen and rejects deleting a triangle corner", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await open(page);
    await calibrate(page, "5.40");
    const sheet = (await page.getByTestId("page-0").boundingBox())!;
    const tap = (x: number, y: number) =>
      page.touchscreen.tap(Math.round(sheet.x + x), Math.round(sheet.y + y));
    await tap(20, 80);
    await tap(220, 80);
    const status = page.locator(".dimension-status");
    await expect(status).toContainText("Ersten Eckpunkt");
    await tap(20, 80);
    await tap(220, 80);
    await tap(220, 180);
    await expect(status).toContainText("7.29 m²");
    const done = page.getByRole("button", { name: "Fertig", exact: true });
    await expect(done).toBeInViewport({ ratio: 1 });
    expect(
      await status.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth &&
          el.scrollHeight <= el.clientHeight,
      ),
    ).toBe(true);
    await done.tap();
    await expect(areas(page)).toHaveText(["Fläche7.29 m²"]);
    await page.getByRole("button", { name: "Bemassung abbrechen" }).tap();
    await tap(150, 105);
    await page.getByTestId("area-vertex-1").click({ button: "right" });
    await page.getByRole("menuitem", { name: "Eckpunkt entfernen" }).click();
    await expect(page.locator("footer")).toContainText("Mindestens drei");
    await expect(areas(page)).toHaveText(["Fläche7.29 m²"]);
  });
});
