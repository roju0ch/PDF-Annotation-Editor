import { expect, test, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { pdfTextFixture } from "../pdfTextFixture";
import { nativeSaveBridge } from "./nativeSaveHarness";

test.use({ deviceScaleFactor: 2 });

async function pinch(page: Page, target: number) {
  return page.getByTestId("page-0").evaluate(async (sheet, target) => {
    const world = sheet.closest<HTMLElement>(".world")!;
    const stage = world.parentElement!;
    const bounds = stage.getBoundingClientRect();
    const x = bounds.x + bounds.width / 2,
      y = bounds.y + bounds.height / 2;
    const before = sheet.getBoundingClientRect();
    const scale = before.width / parseFloat(sheet.style.width);
    const tile = sheet.querySelector(".raster-tile")!;
    const firstChange = new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        observer.disconnect();
        resolve();
      });
      observer.observe(world, { attributes: true, attributeFilter: ["style"] });
    });
    for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
      stage.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          clientX: x,
          clientY: y,
          scale: type === "gesturestart" ? 1 : target / scale,
        }),
      );
    }
    await firstChange;
    const after = sheet.getBoundingClientRect();
    return {
      reused: tile.isConnected,
      liveScale: after.width / parseFloat(sheet.style.width),
      anchorX: x,
      anchorY: y,
      pageX: (x - before.x) / scale,
      pageY: (y - before.y) / scale,
    };
  }, target);
}

// Compare visible glyphs in a device-pixel screenshot with a direct MuPDF render.
// Normalizing by ink energy keeps white page margins from hiding a blurred edge.
function expectInkMatches(
  screen: mupdf.Pixmap,
  reference: mupdf.Pixmap,
  region: mupdf.Rect,
) {
  const actual = screen.getPixels(),
    expected = reference.getPixels();
  const actualStride = screen.getStride(),
    expectedStride = reference.getStride();
  const actualChannels = screen.getNumberOfComponents(),
    expectedChannels = reference.getNumberOfComponents();
  const rx = reference.getX(),
    ry = reference.getY();
  let error = 0,
    ink = 0;
  for (let y = Math.ceil(region[1]); y < Math.floor(region[3]); y++) {
    for (let x = Math.ceil(region[0]); x < Math.floor(region[2]); x++) {
      const value =
        expected[(y - ry) * expectedStride + (x - rx) * expectedChannels];
      const displayed = actual[y * actualStride + x * actualChannels];
      error += (displayed - value) ** 2;
      ink += (255 - value) ** 2;
    }
  }
  expect(ink).toBeGreaterThan(0);
  expect(Math.sqrt(error / ink)).toBeLessThan(0.15);
}

test("macOS settles PDF text and native FreeText on the Retina pixel grid", async ({
  page,
}) => {
  const bytes = pdfTextFixture();
  await nativeSaveBridge(page, "saved", "macos", [
    {
      id: "00000000-0000-4000-8000-000000000001",
      fileName: "Retina-Schriftprobe.pdf",
      base64: bytes.toString("base64"),
    },
  ]);
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto("");
  const sheet = page.getByTestId("page-0");
  const layer = sheet.locator(".detail-layer");
  await expect(
    layer.locator('.annotation-raster[data-rendered="true"]').first(),
  ).toBeAttached();
  const doc = new mupdf.PDFDocument(bytes);
  const pdf = doc.loadPage(0);
  try {
    for (const target of [1.25, 1.65, 2]) {
      const gesture = await pinch(page, target);
      expect(gesture.reused).toBe(true);
      expect(gesture.liveScale).toBeCloseTo(target, 3);
      await expect
        .poll(() =>
          layer.evaluate((element, density) => {
            const tiles = [
              ...element.querySelectorAll<HTMLCanvasElement>(".raster-tile"),
            ];
            return (
              element.dataset.rendering === "false" &&
              tiles.length > 0 &&
              tiles.every(
                (tile) =>
                  Math.abs(Number(tile.dataset.scale) - density) < 0.001,
              )
            );
          }, target * 2),
        )
        .toBe(true);
      await expect(
        layer.locator('.annotation-raster[data-rendered="true"]').first(),
      ).toBeAttached();
      const bounds = (await sheet.boundingBox())!;
      expect(
        Math.abs(bounds.x + gesture.pageX * target - gesture.anchorX),
      ).toBeLessThan(0.5);
      expect(
        Math.abs(bounds.y + gesture.pageY * target - gesture.anchorY),
      ).toBeLessThan(0.5);

      const matrix: mupdf.Matrix = [
        target * 2,
        0,
        0,
        target * 2,
        2 * bounds.x,
        2 * bounds.y,
      ];
      const reference = pdf.toPixmap(
        matrix,
        mupdf.ColorSpace.DeviceRGB,
        false,
        true,
      );
      const image = new mupdf.Image(await page.screenshot({ scale: "device" }));
      const screen = image.toPixmap();
      try {
        for (const region of [
          [33, 51, 205, 122],
          [194, 195, 336, 245],
        ] as mupdf.Rect[]) {
          expectInkMatches(
            screen,
            reference,
            mupdf.Rect.transform(region, matrix),
          );
        }
      } finally {
        screen.destroy();
        image.destroy();
        reference.destroy();
      }
    }
    const before = (await sheet.boundingBox())!;
    await page.mouse.move(550, 380);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(480, 335, { steps: 4 });
    await page.mouse.up({ button: "middle" });
    await expect(layer).toHaveAttribute("data-rendering", "false");
    const after = (await sheet.boundingBox())!;
    expect(after.x - before.x).toBeCloseTo(-70, 1);
    expect(after.y - before.y).toBeCloseTo(-45, 1);
    expect(await page.getByRole("alert").allTextContents()).toEqual([]);
  } finally {
    pdf.destroy();
    doc.destroy();
  }
});
