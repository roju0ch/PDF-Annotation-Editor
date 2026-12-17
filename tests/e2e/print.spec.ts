import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { documentSwitchDialog } from "./documentSwitch";
import * as mupdf from "mupdf";
import {
  nativeSaveBridge,
  openAndEdit,
  state,
  comment,
  type TestWindow,
} from "./nativeSaveHarness";
import { menu, closeMenu, tool } from "./menus";

test("menu and shortcut open a local print copy with uncommitted-to-disk annotations", async ({
  page,
  context,
}) => {
  await page.goto("");
  const print = page.getByRole("button", { name: "Dokument drucken …" });
  await menu(page, "view");
  await expect(print).toBeDisabled();
  await closeMenu(page);
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/fixture.pdf");
  await expect(page.getByLabel("PDF-Seite 1", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await tool(page, "Text", "Druckprobe");
  await page.getByTestId("page-0").click({ position: { x: 90, y: 100 } });
  await expect(page.locator("footer .edit-status")).toContainText(
    "Ungesicherte Änderungen",
  );
  // Headless shells can lack a PDF plug-in. Verify the actual Blob delivered to
  // the new tab, independently of how that browser then displays PDFs.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "pdfViewerEnabled", {
      configurable: true,
      value: true,
    });
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      if (blob instanceof Blob && blob.type === "application/pdf")
        (window as Window & { printTestCopy?: Blob }).printTestCopy = blob;
      return url;
    };
  });
  for (const byMenu of [true, false]) {
    const opened = context.waitForEvent("page");
    if (byMenu) {
      await menu(page, "view");
      await print.click();
    } else await page.keyboard.press("Control+p");
    const preview = await opened;
    await expect(page.locator("footer .edit-status")).toContainText(
      "Druckkopie geöffnet",
    );
    const output = await page.evaluate(async () => {
      const blob = (window as Window & { printTestCopy?: Blob }).printTestCopy;
      if (!blob) throw Error("No PDF was passed to the print tab");
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const doc = new mupdf.PDFDocument(new Uint8Array(output));
    try {
      expect(doc.countPages()).toBe(3);
      const first = doc.loadPage(0);
      try {
        expect(
          first
            .getAnnotations()
            .filter((a) => a.getContents() === "Druckprobe"),
        ).toHaveLength(1);
      } finally {
        first.destroy();
      }
    } finally {
      doc.destroy();
    }
    await expect(page.locator("footer .edit-status")).toContainText(
      "Ungesicherte Änderungen",
    );
    await preview.close();
  }
});

for (const platform of ["macos", "android", "ios"] as const) {
  test(`${platform} hands the edited PDF to native print and preserves the unsaved state`, async ({
    page,
  }) => {
    await nativeSaveBridge(page, "cancelled", platform);
    await openAndEdit(page);
    await page.keyboard.press(platform === "android" ? "Control+p" : "Meta+p");
    await expect(page.locator("footer .edit-status")).toContainText(
      "Drucken abgebrochen",
    );
    const result = await state(page);
    expect(result).toMatchObject({
      acknowledgements: 0,
      workerDirty: true,
      browserDownloads: 0,
    });
    const plugin = platform === "macos" ? "desktop-save" : platform + "-bridge";
    expect(result.calls.at(-1)).toBe(`plugin:${plugin}|print_pdf`);
    expect(result.calls.some((call) => call.endsWith("finish_pdf_save"))).toBe(
      false,
    );
    const chunks = result.transactions[0].chunks.map((chunk) =>
      Buffer.from(chunk, "base64"),
    );
    const doc = new mupdf.PDFDocument(Buffer.concat(chunks));
    try {
      const first = doc.loadPage(0);
      try {
        expect(
          first.getAnnotations().some((a) => a.getContents() === comment),
        ).toBe(true);
      } finally {
        first.destroy();
      }
    } finally {
      doc.destroy();
    }
  });
}

test("Windows IPC receives one edited PDF per menu click and held Ctrl+P", async ({
  page,
}) => {
  await nativeSaveBridge(page, "saved", "windows");
  await openAndEdit(page);
  const status = page.locator("footer .edit-status");
  const command = "plugin:desktop-save|print_pdf";
  await menu(page, "view");
  await page.getByLabel("Seite", { exact: true }).focus();
  await page.keyboard.down("Control");
  await page.keyboard.down("p");
  await expect(status).toContainText("Druckkopie geöffnet");
  // Repeat after the lock is released, not just while the first copy is busy.
  await page.keyboard.down("p");
  await page.keyboard.up("p");
  await page.keyboard.up("Control");
  const firstPrint = await state(page);
  expect(firstPrint.printCopies).toBe(1);
  expect(firstPrint.calls.filter((call) => call === command)).toHaveLength(1);
  await menu(page, "view");
  await page.getByRole("button", { name: "Dokument drucken …" }).click();
  await expect(status).toContainText("Druckkopie geöffnet");
  await expect(status).toContainText("Ungesicherte Änderungen");
  await expect(status).not.toContainText("Druckauftrag übergeben");
  const result = await state(page);
  expect(result).toMatchObject({
    acknowledgements: 0,
    workerDirty: true,
    browserDownloads: 0,
  });
  expect(result.printCopies).toBe(2);
  expect(result.calls.filter((call) => call === command)).toHaveLength(2);
  expect(result.transactions).toHaveLength(2);
  await expect(page.getByRole("button", { name: "Rückgängig" })).toBeEnabled();
  for (const transfer of result.transactions) {
    expect(transfer.received).toBe(transfer.expected);
    const doc = new mupdf.PDFDocument(
      Buffer.concat(
        transfer.chunks.map((chunk) => Buffer.from(chunk, "base64")),
      ),
    );
    try {
      expect(doc.countPages()).toBe(3);
      const first = doc.loadPage(0);
      try {
        expect(
          first.getAnnotations().some((a) => a.getContents() === comment),
        ).toBe(true);
      } finally {
        first.destroy();
      }
    } finally {
      doc.destroy();
    }
  }
});

async function blockedShortcut(page: Page) {
  const cancelled = await page.evaluate(() => {
    const key = new KeyboardEvent("keydown", {
      key: "p",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    return !document.activeElement!.dispatchEvent(key);
  });
  expect(cancelled).toBe(true);
  const result = await state(page);
  expect(result.printCopies).toBe(0);
  expect(result.transactions).toHaveLength(0);
  expect(result.calls).not.toContain("plugin:desktop-save|print_pdf");
}

test("Windows cancels page printing without a PDF and without print permission", async ({
  page,
}) => {
  await nativeSaveBridge(page, "saved", "windows");
  await page.goto("");
  const print = page.getByRole("button", { name: "Dokument drucken …" });
  await menu(page, "view");
  await expect(print).toBeDisabled();
  await blockedShortcut(page);
  await closeMenu(page);
  const source = new mupdf.PDFDocument(await readFile("artifacts/fixture.pdf"));
  const locked = source.saveToBuffer(
    "encrypt=aes-256,owner-password=synthetic,permissions=0",
  );
  try {
    await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles({
      name: "locked.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(locked.asUint8Array()),
    });
  } finally {
    locked.destroy();
    source.destroy();
  }
  await menu(page, "view");
  await expect(print).toHaveAttribute(
    "title",
    "Diese PDF erlaubt das Drucken nicht.",
  );
  await expect(print).toBeDisabled();
  await blockedShortcut(page);
});

test("Windows cancels Ctrl+P even when the discard dialog stops propagation", async ({
  page,
}) => {
  await nativeSaveBridge(page, "saved", "windows");
  await openAndEdit(page);
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/fixture.pdf");
  const dialog = documentSwitchDialog(page);
  await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  await blockedShortcut(page);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  // Legacy WebView2 invokes this same hidden menu control after consuming Ctrl+P.
  await page.evaluate(() => document.getElementById("print-document")!.click());
  await expect(page.locator("footer .edit-status")).toContainText(
    "Druckkopie geöffnet",
  );
  expect((await state(page)).printCopies).toBe(1);
});

test("Windows preview failure is visible and a second print is possible", async ({
  page,
}) => {
  await nativeSaveBridge(page, "failure", "windows");
  await openAndEdit(page);
  await page.keyboard.press("Control+p");
  await expect(page.getByRole("alert")).toContainText(
    "Die Windows-Druckansicht konnte nicht geöffnet werden.",
  );
  await expect(page.locator("footer .edit-status")).toContainText(
    "Ungesicherte Änderungen",
  );
  await page.evaluate(() => {
    (window as unknown as TestWindow).nativeSaveTest.mode = "saved";
  });
  await page.keyboard.press("Control+p");
  await expect(page.locator("footer .edit-status")).toContainText(
    "Druckkopie geöffnet",
  );
  const result = await state(page);
  expect(result.transactions).toHaveLength(2);
  expect(result.acknowledgements).toBe(0);
  expect(result.workerDirty).toBe(true);
});
