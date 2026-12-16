import { zoomWithWheel } from "./viewerInput";
import { expect, test, type Page, type BrowserContext } from "@playwright/test";
import { readFile } from "node:fs/promises";
import * as mupdf from "mupdf";
import {
  nativeSaveBridge,
  saveButton,
  state as saveState,
  type NativeOpenRequest,
  type NativePlatform,
  type TestWindow,
} from "./nativeSaveHarness";
import { closeMenu, menu, tool } from "./menus";
import { documentSwitchDialog } from "./documentSwitch";

// Each page is an isolated WebView with its own mocked native IPC endpoint.
// PDF parsing, annotations, history and export use the real MuPDF worker. This
// does not claim to exercise actual Finder routing or native macOS windows.
const labelB = "pdf-00000000-0000-4000-8000-000000000002";
const filenameA = "Grundriss A – Zürich.pdf";
// Identical basenames in different windows must still resolve distinct origins.
const filenameB = filenameA;
let sourceA: Buffer;
let sourceB: Buffer;
test.beforeAll(async () => {
  sourceA = await readFile("artifacts/fixture.pdf");
  const doc = new mupdf.PDFDocument();
  try {
    doc.insertPage(
      -1,
      doc.addPage([0, 0, 360, 480], 0, {}, "0.3 0.7 0.4 rg 0 0 360 480 re f"),
    );
    const page = doc.loadPage(0);
    try {
      const note = page.createAnnotation("Text");
      note.setRect([100, 100, 124, 124]);
      note.setContents("Originalnotiz nur in B");
      note.update();
    } finally {
      page.destroy();
    }
    const buffer = doc.saveToBuffer("compress=yes");
    try {
      sourceB = Buffer.from(buffer.asUint8Array());
    } finally {
      buffer.destroy();
    }
  } finally {
    doc.destroy();
  }
});
function incoming(
  index: number,
  fileName: string,
  bytes: Buffer,
): NativeOpenRequest {
  return {
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    fileName,
    base64: bytes.toString("base64"),
  };
}
async function rendered(page: Page, fileName: string) {
  await expect(page.locator(".filename")).toHaveText(fileName);
  await expect(page.getByTestId("viewport")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect(page.getByLabel("PDF-Seite 1", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        (globalThis as TestWindow).nativeSaveTest.closeListenerCount(),
      ),
    )
    .toBe(1);
}
async function windowState(page: Page) {
  return page.evaluate(() => {
    const state = (globalThis as TestWindow).nativeSaveTest;
    return {
      reports: state.windowReports,
      calls: state.windowCalls,
      created: state.createdWindows,
      closed: state.closedWindows,
      cancelled: state.cancelledCloses,
      requests: state.closeRequests,
    };
  });
}
async function requestClose(page: Page) {
  // A real native event waits for the handler. Do not block Playwright while
  // the app's asynchronous close-confirmation modal is awaiting a person.
  await page.evaluate(() => {
    void (globalThis as TestWindow).nativeSaveTest.requestWindowClose();
  });
}
async function edit(page: Page, contents: string) {
  await page.bringToFront();
  await tool(page, "FreeText");
  const sheet = (await page.getByTestId("page-0").boundingBox())!;
  await page.mouse.click(
    sheet.x + sheet.width * 0.15,
    sheet.y + sheet.height * 0.4,
  );
  const dialog = page.getByRole("dialog", { name: "Textkommentar erstellen" });
  await dialog.getByLabel("Textkommentar", { exact: true }).fill(contents);
  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".annotation-list button")).toHaveCount(2);
  await expect.poll(async () => (await saveState(page)).workerDirty).toBe(true);
}
async function closeDecision(page: Page, discard: boolean) {
  const dialog = documentSwitchDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(
    "Ungesicherte Änderungen verwerfen und dieses Fenster schließen?",
  );
  await expect(
    dialog.getByRole("button", { name: "Abbrechen", exact: true }),
  ).toBeFocused();
  await dialog
    .getByRole("button", {
      name: discard ? "Verwerfen und schließen" : "Abbrechen",
      exact: true,
    })
    .click();
  await expect(dialog).not.toBeVisible();
}
async function release(page: Page, outcome: "saved" | "cancelled") {
  await page.evaluate((outcome) => {
    const state = (globalThis as TestWindow).nativeSaveTest;
    if (!state.release) throw Error("Expected a pending native save");
    state.release(outcome);
  }, outcome);
}
async function exported(page: Page) {
  const transaction = (await saveState(page)).transactions.at(-1)!;
  const bytes = Buffer.concat(
    transaction.chunks.map((chunk) => Buffer.from(chunk, "base64")),
  );
  expect(bytes.length).toBe(transaction.expected);
  expect(bytes.length).toBe(transaction.received);
  const doc = new mupdf.PDFDocument(new Uint8Array(bytes));
  try {
    expect(doc.wasRepaired()).toBe(false);
    const first = doc.loadPage(0);
    try {
      const annotations = first.getAnnotations();
      expect(
        annotations
          .find((annotation) => annotation.getType() === "FreeText")!
          .getObject()
          .get("AP", "N")
          .isStream(),
      ).toBe(true);
      return {
        pages: doc.countPages(),
        contents: annotations.map((annotation) => annotation.getContents()),
        bytes,
      };
    } finally {
      first.destroy();
    }
  } finally {
    doc.destroy();
  }
}
// All WebViews of one simulated app share the same IPC endpoint. These small
// snapshots each fit one chunk. Rust tests cover multi-chunk staging and races.
async function mockClipboard(context: BrowserContext) {
  const control = { interrupt: false, aborts: 0 };
  let ticket = 0;
  let marked = false;
  let saved: { ticket: number; size: number; marked: boolean } | null = null;
  let snapshot = "";
  await context.exposeFunction(
    "annotationIpc",
    (command: string, args: Record<string, unknown>) => {
      switch (command) {
        case "plugin:pdf-open|begin_annotation_copy":
          marked = args.marked === true;
          return ++ticket;
        case "plugin:pdf-open|append_annotation_copy":
          if (control.interrupt || args.ticket !== ticket || args.offset !== 0)
            throw new Error("IPC interrupted");
          snapshot = String(args.base64);
          saved = {
            ticket,
            size: Buffer.from(snapshot, "base64").length,
            marked,
          };
          return saved.size;
        case "plugin:pdf-open|abort_annotation_copy":
          control.aborts++;
          return;
        case "plugin:pdf-open|annotation_copy_info":
          return saved;
        case "plugin:pdf-open|read_annotation_copy":
          if (args.ticket !== saved?.ticket) throw new Error("stale read");
          return { offset: 0, base64: snapshot };
        default:
          throw new Error("Unexpected annotation IPC command");
      }
    },
  );
  return control;
}
async function twoViewers(
  a: Page,
  b: Page,
  mode: "saved" | "hold" = "hold",
  platform: NativePlatform = "macos",
) {
  await nativeSaveBridge(a, mode, platform, [incoming(1, filenameA, sourceA)], {
    label: "main",
    savedFileName: "Gespeichert A.pdf",
  });
  await nativeSaveBridge(b, mode, platform, [incoming(2, filenameB, sourceB)], {
    label: labelB,
    savedFileName: "Gespeichert B.pdf",
  });
  await Promise.all([a.goto(""), b.goto("")]);
  await Promise.all([rendered(a, filenameA), rendered(b, filenameB)]);
}

for (const platform of ["macos", "windows", "linux"] as const) {
  test(`${platform}: a desktop viewer requests a new window and reports document state without polling on zoom or pan`, async ({
    page,
  }) => {
    await nativeSaveBridge(page, "saved", platform, [], { label: "main" });
    await page.goto("");
    await expect
      .poll(() =>
        page.evaluate(() =>
          (globalThis as TestWindow).nativeSaveTest.closeListenerCount(),
        ),
      )
      .toBe(1);
    await menu(page, "view");
    await page
      .getByRole("button", { name: "Neues Fenster", exact: true })
      .click();
    await expect.poll(async () => (await windowState(page)).created).toBe(1);
    await closeMenu(page);
    await page.evaluate(
      (request) =>
        (globalThis as TestWindow).nativeSaveTest.enqueueOpen(request),
      incoming(1, filenameA, sourceA),
    );
    await rendered(page, filenameA);
    await expect
      .poll(async () => (await windowState(page)).reports.at(-1))
      .toMatchObject({
        hasDocument: true,
        fileName: filenameA,
        busy: false,
        unsaved: false,
      });
    const reports = (await windowState(page)).reports.length;
    const geometry = () =>
      page.getByTestId("page-0").evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        return {
          scale: bounds.width / parseFloat(element.style.width),
          x: bounds.x,
        };
      });
    const before = await geometry();
    const bounds = (await page.getByTestId("viewport").boundingBox())!;
    await page.mouse.move(bounds.x + 280, bounds.y + 220);
    await zoomWithWheel(page, -100);
    await expect
      .poll(async () => (await geometry()).scale)
      .toBeGreaterThan(before.scale);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(bounds.x + 340, bounds.y + 240);
    await page.mouse.up({ button: "middle" });
    await expect.poll(async () => (await geometry()).x).not.toBe(before.x);
    expect((await windowState(page)).reports).toHaveLength(reports);
    expect(
      (await windowState(page)).calls.every(
        (call) => !("label" in call.args) && !("path" in call.args),
      ),
    ).toBe(true);
  });

  test(`${platform}: two viewers share the annotation copy and keep undo and simultaneous native saves independent`, async ({
    page,
    context,
  }) => {
    const other = await context.newPage();
    await mockClipboard(context);
    await twoViewers(page, other, "hold", platform);
    await edit(page, "Bearbeitung ausschließlich A");
    await edit(other, "Bearbeitung ausschließlich B");
    await page.bringToFront();
    await tool(page, "select");
    await menu(page, "annotations");
    await page
      .locator(".annotation-list button")
      .filter({ hasText: "Bearbeitung ausschließlich A" })
      .click();
    await closeMenu(page);
    await page.keyboard.press(platform === "macos" ? "Meta+c" : "Control+c");
    await expect(page.locator("footer .edit-status")).toContainText(
      "1 Markierung kopiert.",
    );
    for (const viewer of [page, other]) {
      await viewer.bringToFront();
      await tool(viewer, "select");
      const sheet = (await viewer.getByTestId("page-0").boundingBox())!;
      await viewer.mouse.click(
        sheet.x + sheet.width * 0.8,
        sheet.y + sheet.height * 0.8,
        { button: "right" },
      );
      const paste = viewer.getByRole("menuitem", {
        name: /^Einfügen\b/,
      });
      await expect(paste).toBeEnabled();
      if (viewer === page) {
        await viewer.keyboard.press("Escape");
      } else {
        await paste.click();
        const list = other.locator(".annotation-list button");
        await expect(list).toHaveCount(3);
        await expect(list.last()).toContainText("Bearbeitung ausschließlich A");
        await other
          .getByRole("button", { name: "Rückgängig", exact: true })
          .click();
        await expect(list).toHaveCount(2);
        await expect(page.locator(".annotation-list button")).toHaveCount(2);
      }
    }
    await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
    await expect(page.locator(".annotation-list button")).toHaveCount(1);
    await expect(other.locator(".annotation-list")).toContainText(
      "Bearbeitung ausschließlich B",
    );
    expect((await saveState(other)).workerDirty).toBe(true);
    await page
      .getByRole("button", { name: "Wiederholen", exact: true })
      .click();
    await expect(page.locator(".annotation-list")).toContainText(
      "Bearbeitung ausschließlich A",
    );
    await Promise.all([saveButton(page).click(), saveButton(other).click()]);
    await expect
      .poll(async () => (await saveState(page)).pendingFinish)
      .toBe(true);
    await expect
      .poll(async () => (await saveState(other)).pendingFinish)
      .toBe(true);
    expect((await saveState(page)).transactions[0]).toMatchObject({
      fileName: filenameA,
      sourceId: incoming(1, filenameA, sourceA).id,
    });
    expect((await saveState(other)).transactions[0]).toMatchObject({
      fileName: filenameB,
      sourceId: incoming(2, filenameB, sourceB).id,
    });
    const resultA = await exported(page),
      resultB = await exported(other);
    expect(resultA.pages).toBe(3);
    expect(resultB.pages).toBe(1);
    expect(resultA.contents).toContain("Independent fixture note");
    expect(resultA.contents).toContain("Bearbeitung ausschließlich A");
    expect(resultA.contents).not.toContain("Bearbeitung ausschließlich B");
    expect(resultB.contents).toContain("Originalnotiz nur in B");
    expect(resultB.contents).toContain("Bearbeitung ausschließlich B");
    expect(resultB.contents).not.toContain("Bearbeitung ausschließlich A");
    expect(resultA.bytes.equals(resultB.bytes)).toBe(false);
    await release(page, "cancelled");
    await expect
      .poll(async () => (await saveState(page)).pendingFinish)
      .toBe(false);
    expect(await saveState(page)).toMatchObject({
      workerDirty: true,
      acknowledgements: 0,
    });
    expect(await saveState(other)).toMatchObject({
      pendingFinish: true,
      workerDirty: true,
      acknowledgements: 0,
    });
    await release(other, "saved");
    await expect
      .poll(async () => (await saveState(other)).workerDirty)
      .toBe(false);
    await expect(other.getByRole("status")).toContainText("Gespeichert B.pdf");
    expect((await saveState(page)).workerDirty).toBe(true);
    await page.evaluate(() => {
      (globalThis as TestWindow).nativeSaveTest.mode = "saved";
    });
    await saveButton(page).click();
    await expect
      .poll(async () => (await saveState(page)).workerDirty)
      .toBe(false);
    await expect(page.getByRole("status")).toContainText("Gespeichert A.pdf");
    expect((await saveState(other)).transactions).toHaveLength(1);
    expect((await saveState(other)).browserDownloads).toBe(0);
  });
}

test("cancelling and approving one Mac close keeps the other viewer and its save usable", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await twoViewers(page, other, "saved");
  await edit(page, "Ungesichert in A");
  await requestClose(page);
  await closeDecision(page, false);
  await expect.poll(async () => (await windowState(page)).cancelled).toBe(1);
  expect((await windowState(page)).closed).toBe(0);
  expect((await windowState(other)).requests).toBe(0);
  await expect(page.locator(".annotation-list")).toContainText(
    "Ungesichert in A",
  );
  expect((await saveState(page)).workerDirty).toBe(true);
  await requestClose(page);
  await closeDecision(page, true);
  await expect.poll(async () => (await windowState(page)).closed).toBe(1);
  expect((await windowState(other)).closed).toBe(0);
  expect((await saveState(page)).calls).not.toContain("plugin:window|destroy");
  // The mock records the native force-close handoff; actually remove only that
  // browser page now, then prove the remaining real worker still edits/exports.
  await page.close({ runBeforeUnload: false });
  await rendered(other, filenameB);
  await edit(other, "Nach dem Schließen von A");
  await saveButton(other).click();
  await expect
    .poll(async () => (await saveState(other)).workerDirty)
    .toBe(false);
  expect((await exported(other)).contents).toContain(
    "Nach dem Schließen von A",
  );
  expect((await windowState(other)).closed).toBe(0);
});

test("Mac close cannot interrupt an outstanding verified save and clean close needs no discard dialog", async ({
  page,
}) => {
  await nativeSaveBridge(
    page,
    "hold",
    "macos",
    [incoming(1, filenameA, sourceA)],
    { label: "main" },
  );
  await page.goto("");
  await rendered(page, filenameA);
  await edit(page, "Speicherung vor dem Schließen");
  await saveButton(page).click();
  await expect
    .poll(async () => (await saveState(page)).pendingFinish)
    .toBe(true);
  await requestClose(page);
  await expect.poll(async () => (await windowState(page)).cancelled).toBe(1);
  await expect(documentSwitchDialog(page)).not.toBeVisible();
  expect((await windowState(page)).closed).toBe(0);
  expect((await saveState(page)).pendingFinish).toBe(true);
  await release(page, "saved");
  await expect
    .poll(async () => (await saveState(page)).workerDirty)
    .toBe(false);
  await expect(saveButton(page)).toBeEnabled();
  await requestClose(page);
  await expect.poll(async () => (await windowState(page)).closed).toBe(1);
  await expect(documentSwitchDialog(page)).not.toBeVisible();
  expect((await saveState(page)).acknowledgements).toBe(1);
});

for (const platform of [
  "macos",
  "windows",
  "linux",
  "android",
  "ios",
] as NativePlatform[]) {
  test(`${platform} without the desktop window capability keeps its existing single-window interface`, async ({
    page,
  }) => {
    await nativeSaveBridge(page, "saved", platform);
    await page.goto("");
    await menu(page, "view");
    await expect(
      page.getByRole("button", { name: "Neues Fenster", exact: true }),
    ).toHaveCount(0);
    expect((await windowState(page)).calls).toEqual([]);
    expect(
      await page.evaluate(() =>
        (globalThis as TestWindow).nativeSaveTest.closeListenerCount(),
      ),
    ).toBe(0);
  });
}

test("a failed desktop cut keeps the originals and a later window reads the last complete copy", async ({
  page,
  context,
}) => {
  const clipboard = await mockClipboard(context);
  await nativeSaveBridge(
    page,
    "saved",
    "windows",
    [incoming(1, filenameA, sourceA)],
    { label: "main" },
  );
  await page.goto("");
  await rendered(page, filenameA);
  await page.getByTestId("viewport").focus();
  await page.keyboard.press("Control+a");
  await expect(page.getByTestId("selection-outline")).toHaveCount(1);
  await page.keyboard.press("Control+c");
  await expect(page.locator("footer .edit-status")).toContainText(
    "1 Markierung kopiert.",
  );
  clipboard.interrupt = true;
  await page.keyboard.press("Control+x");
  await expect(page.getByRole("alert")).toContainText("Annotationskopie");
  await expect.poll(() => clipboard.aborts).toBe(1);
  expect((await saveState(page)).workerDirty).toBe(false);
  await expect(page.locator(".annotation-list button")).toHaveCount(1);
  const other = await context.newPage();
  await nativeSaveBridge(
    other,
    "saved",
    "windows",
    [incoming(2, filenameB, sourceB)],
    { label: labelB },
  );
  await other.goto("");
  await rendered(other, filenameB);
  await page.close();
  const box = (await other.getByTestId("page-0").boundingBox())!;
  await other.mouse.click(box.x + 25, box.y + 25, { button: "right" });
  await other.getByRole("menuitem", { name: /^Einfügen/ }).click();
  await expect(other.locator(".annotation-list button")).toHaveCount(2);
  await expect(other.locator(".annotation-list button").last()).toContainText(
    "Independent fixture note",
  );
});
