import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { nativeSaveBridge } from "./nativeSaveHarness";
import { closeMenu, viewAction, viewOption } from "./menus";

async function geometry(page: Page, index: number) {
  return page.getByTestId(`page-${index}`).evaluate((sheet) => {
    const rect = sheet.getBoundingClientRect();
    const box = sheet.closest(".stage")!.getBoundingClientRect();
    const scale = rect.width / parseFloat(sheet.style.width);
    return {
      scale,
      transform: sheet.closest<HTMLElement>(".world")!.style.transform,
      offset: [
        sheet.closest(".stage")!.scrollLeft,
        sheet.closest(".stage")!.scrollTop,
      ],
      w: box.width,
      h: box.height,
      x: (box.x + box.width / 2 - rect.x) / scale,
      y: (box.y + box.height / 2 - rect.y) / scale,
    };
  });
}

test.use({ deviceScaleFactor: 2 });

for (const native of [false, true]) {
  test(`window resize preserves fit, free view and hit testing (${native ? "macOS bridge" : "browser"})`, async ({
    page,
    browserName,
  }) => {
    if (native)
      await nativeSaveBridge(page, "saved", "macos", [
        {
          id: "00000000-0000-4000-8000-000000000039",
          fileName: "Resize.pdf",
          base64: (await readFile("artifacts/fixture.pdf")).toString("base64"),
        },
      ]);
    const large = { width: 1100, height: 800 };
    await page.setViewportSize(large);
    await page.goto("");
    if (!native)
      await page
        .getByLabel("PDF öffnen", { exact: true })
        .setInputFiles("artifacts/fixture.pdf");
    await expect(
      page.getByLabel("PDF-Seite 1", { exact: true }),
    ).toHaveAttribute("data-rendered", "true");
    await viewAction(page, "Nächste Seite");
    for (const mode of ["continuous", "single"]) {
      await viewOption(page, "Ansicht", mode);
      await page.setViewportSize({ width: 900, height: 640 });
      await expect
        .poll(async () => {
          const g = await geometry(page, 1);
          return Math.abs(
            g.scale - Math.min((g.w - 48) / 400, (g.h - 48) / 500),
          );
        })
        .toBeLessThan(0.002);
      await viewAction(page, "Breite");
      await page.setViewportSize(large);
      await expect
        .poll(async () => {
          const g = await geometry(page, 1);
          return Math.abs(g.scale - (g.w - 48) / 400);
        })
        .toBeLessThan(0.002);
      const fitted = await geometry(page, 1);
      await viewAction(page, "Vergrößern");
      await expect
        .poll(async () => (await geometry(page, 1)).scale)
        .toBeCloseTo(fitted.scale * 1.2, 2);
      const zoomed = await geometry(page, 1);
      await page.mouse.move(450, 380);
      await page.mouse.down({ button: "middle" });
      await page.mouse.move(402, 355);
      await page.mouse.up({ button: "middle" });
      // The pointer event and the following React commit can land in different frames.
      await expect
        .poll(async () => {
          const g = await geometry(page, 1);
          return Math.max(
            Math.abs((g.x - zoomed.x) * zoomed.scale - 48),
            Math.abs((g.y - zoomed.y) * zoomed.scale - 25),
          );
        })
        .toBeLessThan(0.4);
      const anchor = await geometry(page, 1);
      for (const size of [
        { width: 910, height: 750 },
        { width: 980, height: 620 },
        large,
      ]) {
        await page.setViewportSize(size);
        await expect
          .poll(async () => {
            const g = await geometry(page, 1);
            return Math.max(
              Math.abs(g.w - size.width),
              Math.abs(
                g.scale -
                  anchor.scale * Math.min(g.w / anchor.w, g.h / anchor.h),
              ) * 100,
              Math.abs(g.x - anchor.x),
              Math.abs(g.y - anchor.y),
            );
          })
          .toBeLessThan(0.3)
          .catch(async (error) => {
            throw new Error(
              JSON.stringify({
                mode,
                size,
                anchor,
                actual: await geometry(page, 1),
              }) +
                "\n" +
                error.message,
            );
          });
      }
    }
    await viewAction(page, "Vorherige Seite");
    const full = await geometry(page, 0);
    await page.keyboard.press("Control+f");
    await expect
      .poll(async () => (await geometry(page, 0)).w)
      .toBeLessThan(full.w);
    await expect
      .poll(async () => {
        const g = await geometry(page, 0);
        return Math.abs(g.scale - Math.min((g.w - 48) / 300, (g.h - 48) / 400));
      })
      .toBeLessThan(0.002);
    await page.keyboard.press("Escape");
    await closeMenu(page);
    await page.setViewportSize({ width: 780, height: 640 });
    const sheet = page.getByTestId("page-0");
    await expect
      .poll(async () => {
        const g = await geometry(page, 0);
        return Math.max(
          Math.abs(g.w - 780),
          Math.abs(g.scale - Math.min((g.w - 48) / 300, (g.h - 48) / 400)),
        );
      })
      .toBeLessThan(0.002);
    if (native) {
      await expect
        .poll(async () => {
          const { scale } = await geometry(page, 0);
          return sheet.locator(".detail-layer").evaluate((layer, scale) => {
            const tiles = [
              ...layer.querySelectorAll<HTMLCanvasElement>(".raster-tile"),
            ];
            return (
              layer.dataset.rendering === "false" &&
              tiles.length > 0 &&
              tiles.every(
                (t) =>
                  Math.abs(
                    Number(t.dataset.scale) - scale * window.devicePixelRatio,
                  ) < 0.002,
              )
            );
          }, scale);
        })
        .toBe(true);
    }
    const b = (await sheet.boundingBox())!;
    // The fixture has a native sticky note at this point (PDF y grows upwards).
    await page.mouse.click(
      b.x + (b.width * 212) / 300,
      b.y + (b.height * 87) / 400,
    );
    await expect(page.getByTestId("selection-outline")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Rückgängig", exact: true }),
    ).toBeDisabled();
    if (native && browserName === "chromium") {
      const before = await geometry(page, 0);
      const session = await page.context().newCDPSession(page);
      await session.send("Emulation.setDeviceMetricsOverride", {
        width: 780,
        height: 640,
        deviceScaleFactor: 1,
        mobile: false,
      });
      // CDP changes the ratio without sending a native display-change notification.
      await page.evaluate(() => window.dispatchEvent(new Event("resize")));
      await expect
        .poll(() => page.evaluate(() => window.devicePixelRatio))
        .toBe(1);
      await expect
        .poll(() =>
          sheet
            .locator(".raster-tile")
            .first()
            .getAttribute("data-scale")
            .then(Number),
        )
        .toBeCloseTo(before.scale, 3);
      expect(await geometry(page, 0)).toEqual(before);
      await session.detach();
    }
  });
}
