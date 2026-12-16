import { respondToDocumentSwitch } from "./documentSwitch";
import { zoomWithWheel } from "./viewerInput";
import { compositedRaster } from "./compositedRaster";
import { test, expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import * as mupdf from "mupdf";
import { writeSelectionFixture } from "./fixtures";
import { menu, closeMenu, viewAction } from "./menus";
test.beforeAll(() => writeSelectionFixture("artifacts/clipboard-fixture.pdf"));
async function open(page: Page) {
  await page.goto("");
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/clipboard-fixture.pdf");
  await expect(page.getByLabel("PDF-Seite 1")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await expect(page.locator(".annotation-list button")).toHaveCount(5);
}
async function point(page: Page, x: number, y: number, index = 0) {
  const b = (await page.getByTestId(`page-${index}`).boundingBox())!;
  const scale = b.width / (index === 0 ? 300 : 400);
  return { x: b.x + x * scale, y: b.y + y * scale };
}
async function right(page: Page, x: number, y: number, index = 0) {
  const p = await point(page, x, y, index);
  await page.mouse.click(p.x, p.y, { button: "right" });
  await expect(
    page.getByRole("menu", { name: "Annotationsaktionen" }),
  ).toBeVisible();
}
async function download(page: Page, path: string) {
  const promise = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "PDF herunterladen", exact: true })
    .click();
  await (await promise).saveAs(path);
  await expect(
    page.getByRole("button", { name: "PDF herunterladen", exact: true }),
  ).toBeEnabled();
  return new mupdf.PDFDocument(new Uint8Array(await readFile(path)));
}
async function holdFirstCopy(page: Page) {
  // Hold the first real worker copy request until its menu is inspected. This
  // reproduces slow copying without substituting a fake PDF/clipboard response.
  await page.addInitScript(() => {
    const original = Worker.prototype.postMessage;
    let held = false;
    Worker.prototype.postMessage = function (
      message: unknown,
      options?: StructuredSerializeOptions | Transferable[],
    ) {
      const deliver = () =>
        original.call(
          this,
          message,
          Array.isArray(options) ? { transfer: options } : options,
        );
      if (
        !held &&
        message !== null &&
        typeof message === "object" &&
        "type" in message &&
        message.type === "copy"
      ) {
        held = true;
        (window as Window & { finishCopy?: () => void }).finishCopy = deliver;
      } else deliver();
    };
  });
}
async function finishCopy(page: Page) {
  // Shared clipboard setup is asynchronous; wait for the actual worker request.
  await page.waitForFunction(
    () =>
      typeof (window as Window & { finishCopy?: () => void }).finishCopy ===
      "function",
  );
  await page.evaluate(() => {
    const finish = (window as Window & { finishCopy?: () => void }).finishCopy;
    if (!finish) throw new Error("Expected a pending copy request");
    finish();
  });
}
test("right-click menus copy and cut the full selection with native paste and atomic undo", async ({
  page,
  browserName,
}) => {
  await holdFirstCopy(page);
  await open(page);
  await right(page, 30, 30);
  await expect(
    page.getByRole("menuitem", { name: /^Einfügen/ }),
  ).toBeDisabled();
  await page.getByRole("menuitem", { name: /^Alle Kommentare/ }).click();
  await expect(page.getByTestId("selection-outline")).toHaveCount(5);
  await right(page, 80, 140);
  await page.getByRole("menuitem", { name: /^Kopieren/ }).click();
  await expect(
    page.getByRole("button", { name: "Rückgängig", exact: true }),
  ).toBeDisabled();
  await right(page, 30, 30);
  await expect(
    page.getByRole("menuitem", { name: /^Einfügen/ }),
  ).toBeDisabled();
  await finishCopy(page);
  await expect(
    page.getByRole("menuitem", { name: /^Einfügen/ }),
  ).toBeEnabled();
  await page.getByRole("menuitem", { name: /^Einfügen/ }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(10);
  await expect(page.getByTestId("selection-outline")).toHaveCount(5);
  const saved = await download(
    page,
    `artifacts/clipboard-context-${browserName}.pdf`,
  );
  const baseline = new mupdf.PDFDocument(
    new Uint8Array(await readFile("artifacts/clipboard-fixture.pdf")),
  );
  const beforePage = baseline.loadPage(0),
    afterPage = saved.loadPage(0);
  try {
    const before = beforePage.getAnnotations(),
      after = afterPage.getAnnotations();
    expect(after).toHaveLength(10);
    const copiedInk = after
      .slice(5)
      .find((a) => a.getType() === "Ink")!
      .getInkList()[0];
    const pixelPoint = [
      (copiedInk[0][0] + copiedInk[1][0]) / 2,
      (copiedInk[0][1] + copiedInk[1][1]) / 2,
    ];
    await expect
      .poll(() =>
        compositedRaster(page, 0, {
          points: [{ x: pixelPoint[0], y: pixelPoint[1] }],
        }).then(
          ({ colors: [pixel] }) =>
            pixel[0] > 150 &&
            pixel[1] < 100 &&
            pixel[2] < 100 &&
            pixel[3] > 200,
        ),
      )
      .toBe(true);
    const rect = (a: mupdf.PDFAnnotation) =>
      a.getType() === "Ink" ? a.getBounds() : a.getRect();
    const minX = Math.min(...before.map((a) => rect(a)[0])),
      minY = Math.min(...before.map((a) => rect(a)[1]));
    for (let i = 0; i < 5; i++) {
      expect(after[i].getObject().toString()).toBe(
        before[i].getObject().toString(),
      );
      expect(after[i + 5].getType()).toBe(before[i].getType());
      expect(after[i + 5].getColor()).toEqual(before[i].getColor());
      expect(after[i + 5].getFlags()).toBe(before[i].getFlags());
      expect(after[i + 5].getContents()).toBe(before[i].getContents());
      expect(rect(after[i + 5])[0]).toBeCloseTo(
        rect(before[i])[0] - minX + 30,
        0,
      );
      expect(rect(after[i + 5])[1]).toBeCloseTo(
        rect(before[i])[1] - minY + 30,
        0,
      );
      expect(after[i + 5].getObject().get("AP", "N").isStream()).toBe(true);
    }
  } finally {
    beforePage.destroy();
    afterPage.destroy();
    baseline.destroy();
    saved.destroy();
  }
  // Right-click an already selected copy: preserve all five selected objects.
  const box = (await page
    .getByTestId("selection-outline")
    .first()
    .boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
    button: "right",
  });
  await page.getByRole("menuitem", { name: /^Ausschneiden/ }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(5);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(10);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(5);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(10);
});
test("context delete removes only the selected group, supports undo/redo and preserves the clipboard", async ({
  page,
  browserName,
}) => {
  await open(page);
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Control+c");
  await expect(
    page.getByRole("status").filter({ hasText: "5 Markierungen kopiert." }),
  ).toBeVisible();
  const start = await point(page, 90, 130),
    end = await point(page, 220, 215);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("selection-outline")).toHaveCount(3);
  await right(page, 80, 140);
  await page.getByRole("menuitem", { name: "Löschen", exact: true }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(2);
  await expect(page.getByTestId("selection-outline")).toHaveCount(0);
  await expect(
    page.getByRole("menu", { name: "Annotationsaktionen" }),
  ).toHaveCount(0);
  const saved = await download(
    page,
    `artifacts/context-delete-${browserName}.pdf`,
  );
  const baseline = new mupdf.PDFDocument(
    new Uint8Array(await readFile("artifacts/clipboard-fixture.pdf")),
  );
  try {
    for (const index of [0, 1]) {
      const before = baseline.loadPage(index),
        after = saved.loadPage(index);
      try {
        const expected = before
          .getAnnotations()
          .filter(
            (a) => index !== 0 || !["A", "B", "C"].includes(a.getContents()),
          );
        expect(
          after.getAnnotations().map((a) => a.getObject().toString()),
        ).toEqual(expected.map((a) => a.getObject().toString()));
      } finally {
        before.destroy();
        after.destroy();
      }
    }
  } finally {
    baseline.destroy();
    saved.destroy();
  }
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(5);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(2);
  await right(page, 30, 30);
  await page.getByRole("menuitem", { name: /^Einfügen/ }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(7);
  await expect(page.getByTestId("selection-outline")).toHaveCount(5);
});
test("Ctrl+A/C/X/V, rotated target page and text-field shortcuts", async ({
  page,
  browserName,
}) => {
  await open(page);
  await page.getByLabel("PDF öffnen", { exact: true }).focus();
  await page.keyboard.press("Control+a");
  await expect(page.getByTestId("selection-outline")).toHaveCount(5);
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+c");
  await expect(
    page.getByRole("status").filter({ hasText: "5 Markierungen kopiert." }),
  ).toBeVisible();
  await viewAction(page, "Nächste Seite");
  await expect(page.locator(".annotation-list button")).toHaveCount(4);
  const p = await point(page, 20, 20, 1);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press("Control+v");
  await expect(page.locator(".annotation-list button")).toHaveCount(9);
  await expect(page.getByTestId("selection-outline")).toHaveCount(5);
  await page.keyboard.press("Control+x");
  await expect(page.locator(".annotation-list button")).toHaveCount(4);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".annotation-list button")).toHaveCount(9);
  await page.keyboard.press("Control+y");
  await expect(page.locator(".annotation-list button")).toHaveCount(4);
  await page.keyboard.press("Control+v");
  await expect(page.locator(".annotation-list button")).toHaveCount(9);
  await menu(page, "annotations");
  await page.locator(".annotation-list button").first().click();
  const text = page.getByLabel("Annotationsinhalt", { exact: true });
  await text.focus();
  await page.keyboard.press("Control+a");
  await page.keyboard.insertText("Nur Text ersetzen");
  await expect(text).toHaveValue("Nur Text ersetzen");
  await expect(page.getByTestId("selection-outline")).toHaveCount(1);
  await page.keyboard.press("Control+c");
  await expect(page.locator(".annotation-list button")).toHaveCount(9);
  await page.getByRole("button", { name: "Verwerfen", exact: true }).click();
  await closeMenu(page);
  const exported = await download(
    page,
    `artifacts/clipboard-keyboard-${browserName}.pdf`,
  );
  try {
    const p1 = exported.loadPage(1);
    expect(p1.getAnnotations()).toHaveLength(9);
    p1.destroy();
    expect(exported.wasRepaired()).toBe(false);
  } finally {
    exported.destroy();
  }
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles(`artifacts/clipboard-keyboard-${browserName}.pdf`);
  await respondToDocumentSwitch(page, true);
  await expect(page.locator(".filename")).toHaveText(
    `clipboard-keyboard-${browserName}.pdf`,
  );
  await expect(page.getByLabel("PDF-Seite 1")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await right(page, 30, 30);
  await expect(page.getByRole("menuitem", { name: /^Einfügen/ })).toBeEnabled();
  await page.getByRole("menuitem", { name: /^Einfügen/ }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(10);
});
test("touch long-press opens menus without moving selection and cancels on drag or second finger", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Touch injection requires Chromium CDP.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+a");
  const session = await context.newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    points: { x: number; y: number; id: number }[],
  ) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  const a = await point(page, 80, 140);
  await touch("touchStart", [{ ...a, id: 1 }]);
  await expect(page.getByRole("menuitem", { name: /^Kopieren/ })).toBeVisible();
  await touch("touchEnd", []);
  await expect(page.getByTestId("selection-outline")).toHaveCount(5);
  await expect(
    page.getByRole("button", { name: "Rückgängig", exact: true }),
  ).toBeDisabled();
  await page.screenshot({ path: "artifacts/context-touch-selection.png" });
  await page.getByRole("menuitem", { name: /^Kopieren/ }).click();
  const blank = await point(page, 280, 350);
  await touch("touchStart", [{ ...blank, id: 1 }]);
  await expect(page.getByRole("menuitem", { name: /^Einfügen/ })).toBeEnabled();
  await touch("touchEnd", []);
  const bounds = (await page
    .getByRole("menu", { name: "Annotationsaktionen" })
    .boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(8);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(382);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(836);
  await page.screenshot({ path: "artifacts/context-touch-blank.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("selection-outline")).toHaveCount(5);
  await touch("touchStart", [{ ...blank, id: 1 }]);
  await touch("touchMove", [{ x: blank.x - 40, y: blank.y + 5, id: 1 }]);
  await page.waitForTimeout(700);
  await expect(
    page.getByRole("menu", { name: "Annotationsaktionen" }),
  ).toHaveCount(0);
  await touch("touchEnd", []);
  await touch("touchStart", [{ ...a, id: 1 }]);
  await touch("touchStart", [
    { ...a, id: 1 },
    { x: a.x + 50, y: a.y, id: 2 },
  ]);
  await page.waitForTimeout(700);
  await expect(
    page.getByRole("menu", { name: "Annotationsaktionen" }),
  ).toHaveCount(0);
  await touch("touchEnd", []);
  await expect(
    page.getByRole("button", { name: "Rückgängig", exact: true }),
  ).toBeDisabled();
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+a");
  const target = await point(page, 80, 140);
  await touch("touchStart", [{ ...target, id: 1 }]);
  const remove = page.getByRole("menuitem", { name: "Löschen", exact: true });
  await expect(remove).toBeVisible();
  await touch("touchEnd", []);
  const removeBox = (await remove.boundingBox())!;
  await touch("touchStart", [
    {
      x: removeBox.x + removeBox.width / 2,
      y: removeBox.y + removeBox.height / 2,
      id: 1,
    },
  ]);
  await touch("touchEnd", []);
  await expect(page.locator(".annotation-list button")).toHaveCount(0);
  await expect(page.getByTestId("selection-outline")).toHaveCount(0);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".annotation-list button")).toHaveCount(5);
});

// Diagonal ink leaves substantial empty space inside its visible selection box.
test.beforeAll(async () => {
  const doc = new mupdf.PDFDocument(
    new Uint8Array(await readFile("artifacts/fixture.pdf")),
  );
  try {
    for (const index of [0, 1]) {
      const p = doc.loadPage(index);
      try {
        for (const a of p.getAnnotations()) p.deleteAnnotation(a);
        for (const [name, path] of [
          [
            "Diagonal",
            [
              [50, 100],
              [150, 200],
            ],
          ],
          [
            "Second",
            [
              [220, 260],
              [260, 310],
            ],
          ],
        ] as const) {
          const a = p.createAnnotation("Ink");
          a.setInkList([path.map(([x, y]) => [x, y])]);
          a.setContents(name);
          a.setBorderWidth(3);
          a.setColor([1, 0, 0]);
          a.update();
        }
        const note = p.createAnnotation("Text");
        note.setRect([100, 160, 120, 180]);
        note.setContents("Inside box");
        note.update();
        const square = p.createAnnotation("Square");
        square.setRect([70, 220, 90, 240]);
        square.setContents("Locked");
        square.setFlags(mupdf.PDFAnnotation.IS_LOCKED);
        square.update();
      } finally {
        p.destroy();
      }
    }
    const buffer = doc.saveToBuffer("compress=yes");
    try {
      await writeFile("artifacts/context-box.pdf", buffer.asUint8Array());
    } finally {
      buffer.destroy();
    }
  } finally {
    doc.destroy();
  }
});
async function openBoxFixture(page: Page, index = 0) {
  await page.goto("");
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/context-box.pdf");
  await expect(page.getByLabel("PDF-Seite 1")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  if (index) await viewAction(page, "Nächste Seite");
  await expect(page.locator(".annotation-list button")).toHaveCount(4);
  const p = await point(page, 75, 125, index);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId("selection-outline")).toHaveCount(1);
}
for (const index of [0, 1]) {
  test(`right click uses the selected box including gaps and overlapping objects on page ${index + 1}`, async ({
    page,
    browserName,
  }) => {
    await openBoxFixture(page, index);
    if (index) {
      const p = await point(page, 100, 180, index);
      await page.mouse.move(p.x, p.y);
      await zoomWithWheel(page, -80);
    }
    const selected = await page
      .getByTestId("selection-outline")
      .getAttribute("data-annotation-id");
    await right(page, 60, 180, index); // inside diagonal bounds, far from its stroke
    await expect(
      page.getByRole("menuitem", { name: /^Kopieren/ }),
    ).toBeEnabled();
    await page.keyboard.press("Escape");
    await right(page, 110, 170, index); // unselected note must not replace the selection
    await expect(page.getByTestId("selection-outline")).toHaveAttribute(
      "data-annotation-id",
      selected!,
    );
    await page.getByRole("menuitem", { name: "Löschen", exact: true }).click();
    await expect(page.locator(".annotation-list button")).toHaveCount(3);
    await menu(page, "annotations");
    await expect(page.locator(".annotation-list")).not.toContainText(
      "Diagonal",
    );
    await expect(page.locator(".annotation-list")).toContainText("Inside box");
    await closeMenu(page);
    await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
    await expect(page.locator(".annotation-list button")).toHaveCount(4);
    await page.getByTestId("viewport").focus();
    await page.keyboard.press("Control+a");
    await expect(page.getByTestId("selection-outline")).toHaveCount(3);
    await expect(page.getByTestId("group-selection-outline")).toBeVisible();
    await right(page, 170, 230, index); // gap between selected objects
    await expect(
      page.getByRole("menuitem", { name: /^Ausschneiden/ }),
    ).toBeEnabled();
    await page.keyboard.press("Escape");
    await right(page, 80, 230, index); // locked, unselected object inside group bounds
    await expect(
      page.getByRole("menuitem", { name: /^Kopieren/ }),
    ).toBeEnabled();
    await expect(page.getByTestId("selection-outline")).toHaveCount(3);
    await page.screenshot({
      path: `artifacts/context-box-${index}-${browserName}.png`,
    });
    await page.keyboard.press("Escape");
    await right(page, 280, 350, index); // outside group bounds remains the blank menu
    await expect(
      page.getByRole("menuitem", { name: /^Alle Kommentare/ }),
    ).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /^Kopieren/ })).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    await right(page, 170, 230, index);
    await page.getByRole("menuitem", { name: "Löschen", exact: true }).click();
    await expect(page.locator(".annotation-list button")).toHaveCount(1);
    await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
    await expect(page.locator(".annotation-list button")).toHaveCount(4);
  });
}
test("touch holds inside selection boxes preserve the selection; short taps and cancelled holds keep normal behavior", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Touch injection requires Chromium CDP.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await openBoxFixture(page);
  const selected = await page
    .getByTestId("selection-outline")
    .getAttribute("data-annotation-id");
  const session = await context.newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    points: { x: number; y: number; id: number }[],
  ) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  for (const [x, y] of [
    [60, 180],
    [110, 170],
  ]) {
    const p = await point(page, x, y);
    const before = await page.getByTestId("page-0").boundingBox();
    await touch("touchStart", [{ ...p, id: 1 }]);
    await touch("touchMove", [{ x: p.x + 2, y: p.y + 2, id: 1 }]);
    await expect(
      page.getByRole("menuitem", { name: /^Kopieren/ }),
    ).toBeVisible();
    await touch("touchEnd", []);
    expect(await page.getByTestId("page-0").boundingBox()).toEqual(before);
    await expect(page.getByTestId("selection-outline")).toHaveAttribute(
      "data-annotation-id",
      selected!,
    );
    await page.keyboard.press("Escape");
  }
  const nested = await point(page, 110, 170);
  await touch("touchStart", [{ ...nested, id: 1 }]);
  await touch("touchEnd", []);
  await expect(page.getByTestId("selection-outline")).not.toHaveAttribute(
    "data-annotation-id",
    selected!,
  );
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+a");
  const gap = await point(page, 170, 230);
  await touch("touchStart", [{ ...gap, id: 1 }]);
  await expect(page.getByRole("menuitem", { name: /^Kopieren/ })).toBeVisible();
  await touch("touchEnd", []);
  await expect(page.getByTestId("selection-outline")).toHaveCount(3);
  await page.screenshot({ path: "artifacts/context-box-touch.png" });
  await page.keyboard.press("Escape");
  await touch("touchStart", [{ ...gap, id: 1 }]);
  await touch("touchMove", [{ x: gap.x + 35, y: gap.y, id: 1 }]);
  await page.waitForTimeout(700);
  await expect(
    page.getByRole("menu", { name: "Annotationsaktionen" }),
  ).toHaveCount(0);
  await touch("touchEnd", []);
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+a");
  await touch("touchStart", [{ ...gap, id: 1 }]);
  await touch("touchStart", [
    { ...gap, id: 1 },
    { x: gap.x + 50, y: gap.y, id: 2 },
  ]);
  await page.waitForTimeout(700);
  await expect(
    page.getByRole("menu", { name: "Annotationsaktionen" }),
  ).toHaveCount(0);
  await touch("touchEnd", []);
  await expect(page.getByTestId("selection-outline")).toHaveCount(3);
  await expect(
    page.getByRole("button", { name: "Rückgängig", exact: true }),
  ).toBeDisabled();
});

async function openOtherPdf(page: Page) {
  await page.goto("");
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/fixture.pdf");
  await expect(page.getByLabel("PDF-Seite 1")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await expect(page.locator(".annotation-list button")).toHaveCount(1);
}

async function shortcut(page: Page, key: string) {
  await page.bringToFront();
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+" + key);
}

test("a later tab can paste a group after the source closes, until the last tab closes", async ({
  page,
  context,
  browserName,
}) => {
  await open(page);
  await shortcut(page, "a");
  await shortcut(page, "c");
  await expect(page.locator("footer .edit-status")).toContainText(
    "5 Markierungen kopiert.",
  );
  const other = await context.newPage();
  await openOtherPdf(other);
  await viewAction(other, "Nächste Seite");
  await expect(other.locator(".annotation-list button")).toHaveCount(0);
  const sheet = (await other.getByTestId("page-1").boundingBox())!;
  const scale = sheet.width / 400;
  await right(other, 30, 30, 1);
  const paste = other.getByRole("menuitem", { name: /^Einfügen/ });
  await expect(paste).toBeEnabled();
  await page.close();
  await paste.click();
  await expect(other.getByTestId("selection-outline")).toHaveCount(5);
  await shortcut(other, "v");
  await expect(other.locator(".annotation-list button")).toHaveCount(10);
  const doc = await download(other, `artifacts/shared-${browserName}.pdf`);
  const target = doc.loadPage(1);
  try {
    expect(doc.wasRepaired()).toBe(false);
    const native = target.getAnnotations();
    expect(new Set(native.map((a) => a.getObject().asIndirect())).size).toBe(
      10,
    );
    expect(native.every((a) => a.getObject().get("AP", "N").isStream())).toBe(
      true,
    );
    expect(native.slice(5).map((a) => a.getContents())).toEqual(
      native.slice(0, 5).map((a) => a.getContents()),
    );
    const start = native
      .slice(0, 5)
      .map((a) => (a.getType() === "Ink" ? a.getBounds() : a.getRect()));
    // The browser rounds the synthetic click to whole CSS pixels.
    for (const axis of [0, 1]) {
      const delta = Math.min(...start.map((r) => r[axis])) - 30;
      expect(Math.abs(delta) * scale).toBeLessThanOrEqual(1.01);
    }
  } finally {
    target.destroy();
    doc.destroy();
  }
  await other.close();
  const fresh = await context.newPage();
  await openOtherPdf(fresh);
  await right(fresh, 30, 30);
  await expect(
    fresh.getByRole("menuitem", { name: /^Einfügen/ }),
  ).toBeDisabled();
});

test("two different PDFs share the newest selection in both directions with independent undo", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await open(page);
  await openOtherPdf(other);
  await shortcut(other, "a");
  await shortcut(other, "c");
  await expect(other.locator("footer .edit-status")).toContainText(
    "1 Markierung kopiert.",
  );
  await shortcut(page, "v");
  await expect(page.locator(".annotation-list button")).toHaveCount(6);
  await shortcut(page, "a");
  await shortcut(page, "x");
  await expect(page.locator(".annotation-list button")).toHaveCount(0);
  await shortcut(other, "v");
  await expect(other.locator(".annotation-list button")).toHaveCount(7);
  await shortcut(page, "z");
  await expect(page.locator(".annotation-list button")).toHaveCount(6);
  await expect(other.locator(".annotation-list button")).toHaveCount(7);
  await shortcut(other, "z");
  await expect(other.locator(".annotation-list button")).toHaveCount(1);
  await shortcut(other, "y");
  await expect(other.locator(".annotation-list button")).toHaveCount(7);
  await expect(page.locator(".annotation-list button")).toHaveCount(6);
});

test("a delayed cut cannot replace a newer copy or delete the originals", async ({
  page,
  context,
}) => {
  await holdFirstCopy(page);
  await open(page);
  const other = await context.newPage();
  await openOtherPdf(other);
  await shortcut(page, "a");
  await shortcut(page, "x");
  await page.waitForFunction(() => "finishCopy" in window);
  await shortcut(other, "a");
  await shortcut(other, "c");
  await expect(other.locator("footer .edit-status")).toContainText(
    "1 Markierung kopiert.",
  );
  await finishCopy(page);
  await expect(page.getByRole("alert")).toContainText("Zwischenablage");
  await expect(page.locator(".annotation-list button")).toHaveCount(5);
  await expect(
    page.getByRole("button", { name: "Rückgängig", exact: true }),
  ).toBeDisabled();
  await shortcut(page, "v");
  await expect(page.locator(".annotation-list button")).toHaveCount(6);
  await expect(page.locator(".annotation-list button").last()).toContainText(
    "Independent fixture note",
  );
});

test("without SharedWorker the browser explains the local fallback", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "SharedWorker", { value: undefined }),
  );
  await openOtherPdf(page);
  await shortcut(page, "a");
  await shortcut(page, "c");
  await expect(page.locator("footer .edit-status")).toContainText(
    "Nur in diesem Tab",
  );
  await shortcut(page, "v");
  await expect(page.locator(".annotation-list button")).toHaveCount(2);
});
