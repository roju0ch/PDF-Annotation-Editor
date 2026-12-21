import { expect, test, type Page } from "@playwright/test";
import * as mupdf from "mupdf";
import { pdfTextFixture } from "../pdfTextFixture";
import { nativeSaveBridge } from "./nativeSaveHarness";

// The open request can paint the first tiles before ResizeObserver reports
// the real viewport. Require the fitted scale before deriving any gesture.
async function waitForRaster(page: Page, dpr: number, target?: number) {
  const sheet = page.getByTestId("page-0");
  const readiness = () =>
    sheet.evaluate(
      async (sheet, { dpr, target }) => {
        const world = sheet.closest<HTMLElement>(".world")!;
        const measure = () => {
          const stage = world.parentElement!.getBoundingClientRect();
          // Fit leaves a 24 CSS pixel margin on each side.
          const scale =
            target ??
            Math.min(
              (stage.width - 48) / parseFloat(sheet.style.width),
              (stage.height - 48) / parseFloat(sheet.style.height),
            );
          const layer = sheet.querySelector<HTMLElement>(".detail-layer");
          if (!layer) return "missing detail layer";
          const style = getComputedStyle(world);
          const layout = Number(sheet.parentElement!.style.zoom);
          const tiles = [
            ...layer.querySelectorAll<HTMLCanvasElement>(
              ".raster-tile, .annotation-raster",
            ),
          ];
          if (
            style.willChange === "auto" &&
            new DOMMatrixReadOnly(style.transform).a === 1 &&
            Math.abs(layout - scale) < 0.001 &&
            layer.dataset.rendering === "false" &&
            layer.querySelector(".raster-tile") &&
            layer.querySelector(".annotation-raster") &&
            tiles.every(
              (tile) =>
                tile.dataset.rendered === "true" &&
                Math.abs(Number(tile.dataset.scale) - scale * dpr) < 0.001,
            )
          )
            return "ready";
          return {
            scale,
            layout,
            transform: style.transform,
            rendering: layer.dataset.rendering,
            densities: tiles.map((tile) => tile.dataset.scale),
          };
        };
        const state = measure();
        if (state !== "ready") return state;
        // Allow a paint between the DOM update and the device screenshot.
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        return measure();
      },
      { dpr, target },
    );
  await expect
    .poll(readiness, {
      message: `Waiting for ${target ?? "page fit"} at DPR ${dpr}`,
    })
    .toBe("ready");
}

// Page zero starts at the world origin. Read its position outside the CSS
// zoom wrapper so all WebKit versions report viewport coordinates.
async function pageOrigin(page: Page) {
  return page.getByTestId("world").evaluate((world) => {
    const { x, y } = world.getBoundingClientRect();
    return { x, y };
  });
}

async function zoom(page: Page, target: number, wheel: boolean) {
  return page.getByTestId("page-0").evaluate(
    async (sheet, { target, wheel }) => {
      const world = sheet.closest<HTMLElement>(".world")!;
      const stage = world.parentElement!;
      const bounds = stage.getBoundingClientRect();
      // Zoom off center with the wheel to exercise fractional translations.
      const x = bounds.x + bounds.width / 2 - (wheel ? 47 : 0),
        y = bounds.y + bounds.height / 2 - (wheel ? 21 : 0);
      const before = world.getBoundingClientRect();
      const scale = Number(sheet.parentElement!.style.zoom);
      // Some WebKit versions report the sheet width in pre-zoom CSS
      // pixels. The width ratio still measures the live transform.
      const width = sheet.getBoundingClientRect().width;
      const tile = sheet.querySelector(".raster-tile")!;
      const firstChange = new Promise<void>((resolve) => {
        const observer = new MutationObserver(() => {
          if (new DOMMatrixReadOnly(world.style.transform).a === 1) return;
          observer.disconnect();
          resolve();
        });
        observer.observe(world, {
          attributes: true,
          attributeFilter: ["style"],
        });
      });
      if (wheel) {
        stage.dispatchEvent(
          new WheelEvent("wheel", {
            ctrlKey: true,
            clientX: x,
            clientY: y,
            deltaY: -Math.log(target / scale) / 0.002,
            cancelable: true,
            bubbles: true,
          }),
        );
      } else {
        for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
          stage.dispatchEvent(
            Object.assign(
              new Event(type, { bubbles: true, cancelable: true }),
              {
                clientX: x,
                clientY: y,
                scale: type === "gesturestart" ? 1 : target / scale,
              },
            ),
          );
        }
      }
      await firstChange;
      const after = sheet.getBoundingClientRect();
      return {
        reused: tile.isConnected,
        liveScale: scale * (after.width / width),
        anchorX: x,
        anchorY: y,
        pageX: (x - before.x) / scale,
        pageY: (y - before.y) / scale,
      };
    },
    { target, wheel },
  );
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

async function checkZoom(
  page: Page,
  platform: "macos" | "linux",
  dpr: number,
  targets: readonly number[],
) {
  const bytes = pdfTextFixture();
  await nativeSaveBridge(page, "saved", platform, [
    {
      id: "00000000-0000-4000-8000-000000000001",
      fileName: "Schriftprobe.pdf",
      base64: bytes.toString("base64"),
    },
  ]);
  await page.setViewportSize({
    width: 1100,
    height: platform === "linux" ? 761 : 760,
  });
  await page.goto("");
  await waitForRaster(page, dpr);
  const doc = new mupdf.PDFDocument(bytes);
  const pdf = doc.loadPage(0);
  try {
    // Measure all zooms against the original document point, so snapping
    // the displayed pixels cannot hide drift across successive gestures.
    let anchor;
    for (const target of targets) {
      const gesture = await zoom(page, target, platform === "linux");
      anchor ??= gesture;
      expect(gesture.reused).toBe(true);
      expect(gesture.liveScale).toBeCloseTo(target, 3);
      await waitForRaster(page, dpr, target);
      const bounds = await pageOrigin(page);
      expect(
        Math.abs(bounds.x + anchor.pageX * target - gesture.anchorX),
      ).toBeLessThan(0.5);
      expect(
        Math.abs(bounds.y + anchor.pageY * target - gesture.anchorY),
      ).toBeLessThan(0.5);

      const matrix: mupdf.Matrix = [
        target * dpr,
        0,
        0,
        target * dpr,
        dpr * bounds.x,
        dpr * bounds.y,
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
    const before = await pageOrigin(page);
    await page.mouse.move(550, 380);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(480, 335, { steps: 4 });
    await page.mouse.up({ button: "middle" });
    await waitForRaster(page, dpr, targets.at(-1));
    const after = await pageOrigin(page);
    expect(after.x - before.x).toBeCloseTo(-70, 1);
    expect(after.y - before.y).toBeCloseTo(-45, 1);
    expect(await page.getByRole("alert").allTextContents()).toEqual([]);
  } finally {
    pdf.destroy();
    doc.destroy();
  }
}

for (const [platform, dpr, targets] of [
  ["macos", 2, [1.25, 1.65, 2]],
  ["linux", 1, [1.94, 1.5, 2]],
  ["linux", 2, [1.94]],
] as const) {
  test.describe(`${platform} at DPR ${dpr}`, () => {
    test.use({ deviceScaleFactor: dpr });
    test("settles PDF text and native FreeText on the display pixel grid", async ({
      page,
    }) => {
      await checkZoom(page, platform, dpr, targets);
    });
  });
}
