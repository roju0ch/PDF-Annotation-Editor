import { taggedPdf } from "../taggedPdf";
import { withContentCredentials } from "../contentCredentials";
import { orderForm } from "../formFixture";
import { compositedRaster } from "./compositedRaster";
import { respondToDocumentSwitch } from "./documentSwitch";
import { test, expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import * as m from "mupdf";
import { menu, closeMenu, tool, viewAction } from "./menus";
async function fixture(path: string, labels: string[], form = false) {
  const doc = new m.PDFDocument(),
    font = doc.addSimpleFont(new m.Font("Helvetica"));
  for (const [i, label] of labels.entries()) {
    const content = `${i % 3 === 0 ? "1 0 0" : i % 3 === 1 ? "0 0.7 0" : "0 0 1"} rg 20 20 260 80 re f 0 0 0 rg BT /F 24 Tf 40 320 Td (${label}) Tj ET`;
    doc.insertPage(
      -1,
      doc.addPage([0, 0, 300, 400], 0, { Font: { F: font } }, content),
    );
    const page = doc.loadPage(i),
      note = page.createAnnotation("Text");
    note.setRect([120, 120, 144, 144]);
    note.setContents(`Note ${label}`);
    note.update();
    page.destroy();
  }
  if (form) doc.getTrailer().get("Root").put("AcroForm", { Fields: [] });
  const b = doc.saveToBuffer("compress=yes");
  try {
    await writeFile(path, b.asUint8Array());
  } finally {
    b.destroy();
    doc.destroy();
  }
}
test.beforeAll(async () => {
  await writeFile("artifacts/tagged.pdf", taggedPdf());
  await writeFile("artifacts/Layer-A.pdf", taggedPdf("A", "ON"));
  await writeFile("artifacts/Layer-B.pdf", taggedPdf("B", "OFF"));
  await fixture("artifacts/Plan A.pdf", ["A1", "A2", "A3"]);
  await fixture("artifacts/Plan B.pdf", ["B1", "B2"]);
  await fixture("artifacts/pages-main.pdf", ["A", "B", "C"]);
  await fixture("artifacts/pages-add.pdf", ["D", "E"]);
  await fixture(
    "artifacts/pages-form.pdf",
    ["Form A", "Form B", "Form C"],
    true,
  );
  await fixture(
    "artifacts/pages-many.pdf",
    Array.from({ length: 50 }, (_, i) => `Page ${i + 1}`),
  );
});
async function open(page: Page, file = "artifacts/pages-main.pdf") {
  await page.goto("");
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles(file);
  await expect(page.getByLabel("PDF-Seite 1")).toHaveAttribute(
    "data-rendered",
    "true",
  );
}
async function overview(page: Page) {
  if (!(await page.locator("#pages-menu").isVisible()))
    await page
      .getByRole("button", { name: "Seitenübersicht", exact: true })
      .click();
  // The popover's toggle event mounts virtual rows asynchronously.
  await expect(page.locator("#pages-menu .page-card").first()).toBeVisible();
}
async function ids(page: Page) {
  return page
    .locator(".page-card")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-page-id")));
}
async function download(page: Page, file: string) {
  await closeMenu(page);
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "PDF herunterladen", exact: true })
    .click();
  await (await pending).saveAs(file);
  const doc = new m.PDFDocument(new Uint8Array(await readFile(file)));
  try {
    expect(doc.wasRepaired()).toBe(false);
    return Array.from({ length: doc.countPages() }, (_, i) => {
      const p = doc.loadPage(i),
        text = p.toStructuredText("");
      try {
        return {
          text: text.asText().trim(),
          comments: p.getAnnotations().map((a) => a.getContents()),
        };
      } finally {
        text.destroy();
        p.destroy();
      }
    });
  } finally {
    doc.destroy();
  }
}
async function add(page: Page, file: string, where = "end") {
  await overview(page);
  await page.getByLabel("PDF einfügen", { exact: true }).selectOption(where);
  const chooser = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: "PDF hinzufügen …", exact: true })
    .click();
  await (await chooser).setFiles(file);
}

const dropDialog = (page: Page) =>
  page.getByRole("dialog", { name: "PDF hinzufügen oder öffnen?" });
const drop = (page: Page, files: string | string[] = "artifacts/Plan B.pdf") =>
  page.getByTestId("viewport").drop({ files });

for (const append of [true, false]) {
  test(`PDF drop ${append ? "at the end" : "after page 2"} keeps unsaved notes through undo, redo and export`, async ({
    page,
    browserName,
  }) => {
    await page.goto("");
    await drop(page, "artifacts/Plan A.pdf");
    await expect(page.locator(".filename")).toHaveText("Plan A.pdf");
    await expect(dropDialog(page)).not.toBeVisible();
    // Mark both sides of the insertion point before dropping the second PDF.
    for (const i of [1, 3]) {
      if (i === 3) {
        await viewAction(page, "Nächste Seite");
        await viewAction(page, "Nächste Seite");
      }
      await tool(page, "Text", `Neu A${i}`);
      await page.getByTestId(`page-${i - 1}`).click();
      await expect(page.locator(".annotation-list")).toContainText(`Neu A${i}`);
    }
    await viewAction(page, "Vorherige Seite");
    await expect(page.locator(".view-toggle")).toContainText("2/3");
    await drop(page);
    const dialog = dropDialog(page);
    await expect(dialog).toContainText("Plan B.pdf");
    await expect(dialog).toContainText("Seite 2 von 3");
    await expect(dialog.getByText("Am Ende anhängen")).toBeFocused();
    if (append) {
      await page.screenshot({ path: `artifacts/pdf-drop-${browserName}.png` });
      await page.keyboard.press("Enter");
    } else {
      await dialog.getByText("Nach der aktuellen Seite einfügen").click();
    }
    const first = append ? 4 : 3;
    await expect(page.locator(".view-toggle")).toContainText(`${first}/5`);
    await expect(page.locator(".filename")).toHaveText("Plan A.pdf");
    await expect(page.locator(".annotation-list")).toContainText("Note B1");
    await overview(page);
    await expect(page.locator(".page-card")).toHaveCount(5);
    await expect(page.getByLabel(`Miniatur Seite ${first}`)).toHaveAttribute(
      "data-rendered",
      "true",
    );
    await expect(page.getByLabel(`Seite ${first} anzeigen`)).toHaveAttribute(
      "aria-current",
      "page",
    );
    await closeMenu(page);
    await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
    await expect(page.locator(".sheet")).toHaveCount(3);
    await expect(page.locator("footer .edit-status")).toContainText(
      "Ungesicherte Änderungen",
    );
    await page
      .getByRole("button", { name: "Wiederholen", exact: true })
      .click();
    await expect(page.locator(".sheet")).toHaveCount(5);
    const saved = await download(
      page,
      `artifacts/drop-${append ? "end" : "after"}-${browserName}.pdf`,
    );
    const labels = append
      ? ["A1", "A2", "A3", "B1", "B2"]
      : ["A1", "A2", "B1", "B2", "A3"];
    expect(saved).toEqual(
      labels.map((text) => ({
        text,
        comments:
          text === "A1" || text === "A3"
            ? [`Note ${text}`, `Neu ${text}`]
            : [`Note ${text}`],
      })),
    );
  });
}

test("PDF drop appends three pages with Content Credentials to an editable form", async ({
  page,
  browserName,
}) => {
  const form = "artifacts/credentials-form.pdf";
  const list = "artifacts/credentials-list.pdf";
  await writeFile(form, withContentCredentials(orderForm(), "form"));
  await writeFile(
    list,
    withContentCredentials(await readFile("artifacts/pages-main.pdf"), "list"),
  );
  await open(page, form);
  const name = page.getByLabel("Name", { exact: true }).first();
  await name.fill("Birke");
  await name.press("Tab");
  await drop(page, list);
  await dropDialog(page).getByText("Am Ende anhängen").click();
  await expect(page.locator(".view-toggle")).toContainText("3/5");
  await expect(page.locator("footer .edit-status")).toContainText(
    "C2PA-Herkunftsnachweis",
  );
  const file = `artifacts/credentials-result-${browserName}.pdf`;
  const result = await download(page, file);
  expect(result.slice(2).map((p) => p.text)).toEqual(["A", "B", "C"]);
  await page.reload();
  await open(page, file);
  await expect(name).toHaveValue("Birke");
  await name.fill("Eiche");
  await expect(page.getByLabel("Name", { exact: true }).last()).toHaveValue(
    "Eiche",
  );
});

test("PDF drop between two tagged pages preserves both trees and same-named layers", async ({
  page,
  browserName,
}) => {
  await open(page, "artifacts/Layer-A.pdf");
  const color = async (index: number) => {
    await expect(
      page.getByLabel(`PDF-Seite ${index + 1}`, { exact: true }),
    ).toHaveAttribute("data-rendered", "true");
    return (
      await compositedRaster(page, index, {
        points: [{ x: 0.5, y: 0.75 }],
        space: "fraction",
      })
    ).colors[0];
  };
  expect(await color(0)).toEqual([255, 0, 0, 255]);
  await drop(page, "artifacts/Layer-B.pdf");
  await dropDialog(page).getByText("Nach der aktuellen Seite einfügen").click();
  await expect(page.locator(".view-toggle")).toContainText("2/4");
  await expect(page.locator("footer .edit-status")).not.toContainText(
    "unvollständig",
  );
  expect(await color(1)).toEqual([255, 255, 255, 255]);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(2);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(4);
  const file = `artifacts/merged-layers-${browserName}.pdf`;
  const saved = await download(page, file);
  expect(saved.map((p) => p.text)).toEqual(["A1", "B1", "B2", "A2"]);
  const result = new m.PDFDocument(new Uint8Array(await readFile(file)));
  try {
    expect(result.countLayers()).toBe(2);
    expect(
      result.getTrailer().get("Root", "MarkInfo", "Marked").asBoolean(),
    ).toBe(true);
    expect(
      result.getTrailer().get("Root", "StructTreeRoot", "ParentTree", "Nums")
        .length,
    ).toBe(12);
  } finally {
    result.destroy();
  }
});

test("PDF drop after page 5 preserves a tagged source and lets the user append untagged pages", async ({
  page,
  browserName,
}) => {
  await open(page, "artifacts/pages-many.pdf");
  await overview(page);
  await page.getByLabel("Seite 5 anzeigen", { exact: true }).click();
  await closeMenu(page);
  await expect(page.locator(".view-toggle")).toContainText("5/50");
  await drop(page, "artifacts/tagged.pdf");
  await dropDialog(page).getByText("Nach der aktuellen Seite einfügen").click();
  await expect(page.locator(".view-toggle")).toContainText("6/52");
  await expect(page.locator("footer .edit-status")).toContainText("Tags");
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(50);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(52);
  await drop(page, "artifacts/tagged.pdf");
  await dropDialog(page).getByText("Am Ende anhängen").click();
  await expect(page.locator(".view-toggle")).toContainText("53/54");
  await overview(page);
  await expect(page.getByText("Ausgewählte Seiten löschen")).toBeDisabled();
  await add(page, "artifacts/pages-add.pdf");
  await expect(page.locator(".view-toggle")).toContainText("55/56");
  await expect(page.getByRole("alert")).not.toBeVisible();
  const saved = await download(
    page,
    `artifacts/tagged-insert-${browserName}.pdf`,
  );
  expect(saved.slice(4, 8).map((p) => p.text)).toEqual([
    "Page 5",
    "B1",
    "B2",
    "Page 6",
  ]);
  expect(saved.slice(-4).map((p) => p.text)).toEqual(["B1", "B2", "D", "E"]);
});

test("PDF drop cancellation and rejected imports preserve the document and its redo history", async ({
  page,
}) => {
  await open(page);
  await drop(page);
  await dropDialog(page).getByText("Am Ende anhängen").click();
  await expect(page.locator(".sheet")).toHaveCount(5);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(3);
  await drop(page, ["artifacts/Plan A.pdf", "artifacts/Plan B.pdf"]);
  await expect(page.getByRole("alert")).toContainText("einzelne PDF");
  await drop(page);
  await dropDialog(page).getByText("Abbrechen").click();
  await expect(page.getByTestId("viewport")).toBeFocused();
  await drop(page);
  await page.keyboard.press("Control+y");
  await page.keyboard.press("Escape");
  await expect(dropDialog(page)).not.toBeVisible();
  await drop(page, "artifacts/pages-form.pdf");
  await dropDialog(page).getByText("Nach der aktuellen Seite einfügen").click();
  await expect(page.getByRole("alert")).toContainText("Formular");
  await expect(page.locator(".filename")).toHaveText("pages-main.pdf");
  await expect(page.locator(".sheet")).toHaveCount(3);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(5);
});

test("PDF drop only replaces a dirty document after an explicit choice and confirmation", async ({
  page,
}) => {
  await open(page);
  await tool(page, "Text", "Entwurf");
  await page.getByTestId("page-0").click();
  await expect(page.locator(".annotation-list")).toContainText("Entwurf");
  for (const accept of [false, true]) {
    await drop(page);
    await dropDialog(page).getByText("Als neues Dokument öffnen").click();
    await respondToDocumentSwitch(page, accept);
    if (!accept) {
      await expect(page.locator(".filename")).toHaveText("pages-main.pdf");
      await expect(page.locator(".annotation-list")).toContainText("Entwurf");
    }
  }
  await expect(page.locator(".filename")).toHaveText("Plan B.pdf");
  await expect(page.locator(".sheet")).toHaveCount(2);
  await expect(page.locator(".annotation-list")).toContainText("Note B1");
});

test("PDF drop into an empty form allows both insertions, cancellation and opening", async ({
  page,
}) => {
  await open(page, "artifacts/pages-form.pdf");
  await drop(page);
  const dialog = dropDialog(page);
  await expect(dialog.getByText("Am Ende anhängen")).toBeEnabled();
  await expect(
    dialog.getByText("Nach der aktuellen Seite einfügen"),
  ).toBeEnabled();
  await dialog.getByText("Abbrechen").click();
  await expect(page.locator(".sheet")).toHaveCount(3);
  await drop(page);
  await dialog.getByText("Nach der aktuellen Seite einfügen").click();
  await expect(page.locator(".sheet")).toHaveCount(5);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(3);
  await drop(page);
  await dialog.getByText("Als neues Dokument öffnen").click();
  await expect(page.locator(".filename")).toHaveText("Plan B.pdf");
});

test("drag page order, insert PDF after current page, undo/redo and export preserve comments and contents", async ({
  page,
  browserName,
}) => {
  await open(page);
  const viewport = await page.getByTestId("viewport").boundingBox();
  await overview(page);
  await expect(page.getByLabel("Miniatur Seite 1")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  expect(await page.getByTestId("viewport").boundingBox()).toEqual(viewport);
  const original = await ids(page),
    first = (await page
      .locator('.page-card[data-page-index="0"]')
      .boundingBox())!,
    last = (await page
      .locator('.page-card[data-page-index="2"]')
      .boundingBox())!;
  await page.mouse.move(first.x + 50, first.y + 30);
  await page.mouse.down();
  await page.mouse.move(last.x + 50, last.y + last.height - 5, { steps: 12 });
  await expect(page.getByTestId("page-insertion")).toBeVisible();
  await page.mouse.up();
  await expect
    .poll(() => ids(page))
    .toEqual([original[1], original[2], original[0]]);
  await expect(
    page.getByRole("button", { name: "Seite 3 anzeigen", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await closeMenu(page);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await overview(page);
  await expect.poll(() => ids(page)).toEqual(original);
  await closeMenu(page);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await overview(page);
  await expect
    .poll(() => ids(page))
    .toEqual([original[1], original[2], original[0]]);
  await page
    .getByRole("button", { name: "Seite 1 anzeigen", exact: true })
    .click();
  await add(page, "artifacts/pages-add.pdf", "after");
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 5");
  await expect(page.getByLabel("Miniatur Seite 2")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await expect(page.getByLabel("PDF-Seite 2", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await page.screenshot({ path: `artifacts/pages-desktop-${browserName}.png` });
  await closeMenu(page);
  await menu(page, "annotations");
  await expect(page.locator(".annotation-list button")).toContainText("Note D");
  await page.locator(".annotation-list button").click();
  await page.getByLabel("Annotationsinhalt", { exact: true }).fill("Edited D");
  await page.getByRole("button", { name: "Übernehmen", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Übernehmen", exact: true }),
  ).toBeDisabled();
  const saved = await download(
    page,
    `artifacts/pages-export-${browserName}.pdf`,
  );
  expect(saved.map((p) => p.text)).toEqual(["B", "D", "E", "C", "A"]);
  expect(saved.map((p) => p.comments)).toEqual([
    ["Note B"],
    ["Edited D"],
    ["Note E"],
    ["Note C"],
    ["Note A"],
  ]);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await overview(page);
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 3");
  await closeMenu(page);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await overview(page);
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 5");
});
test("append, keyboard move, invalid PDF rejection, and bounded thumbnails for long documents", async ({
  page,
  browserName,
}) => {
  await open(page);
  await add(page, "artifacts/pages-add.pdf");
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 5");
  await page
    .getByRole("button", { name: "Seite nach vorne verschieben", exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Seite 3 anzeigen", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  const saved = await download(
    page,
    `artifacts/pages-append-${browserName}.pdf`,
  );
  expect(saved.map((p) => p.text)).toEqual(["A", "B", "D", "C", "E"]);
  await add(page, "artifacts/pages-form.pdf");
  await expect(page.getByRole("alert")).toContainText("Formular");
  await overview(page);
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 5");
  await closeMenu(page);
  await page.getByRole("button", { name: "Meldung schließen" }).click();
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/pages-many.pdf");
  await respondToDocumentSwitch(page, true);
  await overview(page);
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 50");
  expect(await page.locator(".page-thumbnail canvas").count()).toBeLessThan(12);
  await page.getByTestId("page-list").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(
    page.getByRole("button", { name: "Seite 50 anzeigen", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Miniatur Seite 50", { exact: true }),
  ).toHaveAttribute("data-rendered", "true");
  expect(await page.locator(".page-thumbnail canvas").count()).toBeLessThan(12);
});
test("mobile long-press drag, scrolling and cancellation", async ({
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
  await overview(page);
  const original = await ids(page),
    session = await context.newCDPSession(page);
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    points: { x: number; y: number; id: number }[],
  ) => session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  const first = (await page
      .locator('.page-card[data-page-index="0"]')
      .boundingBox())!,
    second = (await page
      .locator('.page-card[data-page-index="1"]')
      .boundingBox())!;
  await touch("touchStart", [{ x: first.x + 50, y: first.y + 30, id: 1 }]);
  await expect(page.getByTestId("page-insertion")).toBeVisible();
  await touch("touchMove", [
    { x: second.x + 50, y: second.y + second.height - 5, id: 1 },
  ]);
  await touch("touchEnd", []);
  await expect
    .poll(() => ids(page))
    .toEqual([original[1], original[0], original[2]]);
  await expect(page.getByLabel("Miniatur Seite 2")).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await page.screenshot({ path: "artifacts/pages-mobile.png" });
  const moved = (await page
    .locator('.page-card[data-page-index="1"]')
    .boundingBox())!;
  await touch("touchStart", [{ x: moved.x + 50, y: moved.y + 30, id: 1 }]);
  await expect(page.getByTestId("page-insertion")).toBeVisible();
  await page.keyboard.press("Escape");
  await touch("touchEnd", []);
  await overview(page);
  await expect
    .poll(() => ids(page))
    .toEqual([original[1], original[0], original[2]]);
  await closeMenu(page);
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/pages-many.pdf");
  await respondToDocumentSwitch(page, true);
  await overview(page);
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 50");
  const row = (await page
    .getByRole("button", { name: "Seite 2 anzeigen", exact: true })
    .boundingBox())!;
  await touch("touchStart", [{ x: row.x + 50, y: row.y + 70, id: 1 }]);
  await touch("touchMove", [{ x: row.x + 50, y: row.y - 50, id: 1 }]);
  await touch("touchEnd", []);
  await expect
    .poll(() => page.getByTestId("page-list").evaluate((el) => el.scrollTop))
    .toBeGreaterThan(80);
  await expect(page.getByTestId("page-insertion")).toHaveCount(0);
  await closeMenu(page);
  await expect(
    page.getByRole("button", { name: "Rückgängig", exact: true }),
  ).toBeDisabled();
});

for (const group of [false, true]) {
  test(`drag autoscroll retains ${group ? "group" : "single-page"} capture through virtual rows`, async ({
    page,
    browserName,
  }) => {
    await open(page, "artifacts/pages-many.pdf");
    await overview(page);
    if (group)
      await page
        .getByRole("button", { name: "Seite 3 anzeigen", exact: true })
        .click({ modifiers: ["Control"] });
    const first = (await page
      .getByRole("button", { name: "Seite 1 anzeigen", exact: true })
      .boundingBox())!;
    const list = page.getByTestId("page-list"),
      box = (await list.boundingBox())!;
    await page.mouse.move(first.x + 50, first.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 70, box.y + box.height - 3, { steps: 6 });
    await expect
      .poll(
        () =>
          list.evaluate(
            (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
          ),
        { timeout: 20000 },
      )
      .toBeLessThan(2);
    await page.mouse.up();
    await expect(
      page.getByRole("button", {
        name: group ? "Seite 49 anzeigen" : "Seite 50 anzeigen",
        exact: true,
      }),
    ).toHaveAttribute("aria-current", "page");
    await closeMenu(page);
    await overview(page);
    await expect(
      page.getByLabel("Miniatur Seite 50", { exact: true }),
    ).toHaveAttribute("data-rendered", "true");
    const saved = await download(
      page,
      `artifacts/pages-autoscroll-${group ? "group-" : ""}${browserName}.pdf`,
    );
    expect(saved.map((p) => p.text)).toEqual([
      ...Array.from({ length: 49 }, (_, i) => `Page ${i + 2}`).filter(
        (p) => !group || p !== "Page 3",
      ),
      "Page 1",
      ...(group ? ["Page 3"] : []),
    ]);
  });
}

for (const mobile of [false, true]) {
  test(`page rotation ${mobile ? "with touch" : "with mouse and continuous view"} preserves native comments and refreshes geometry`, async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      mobile && browserName !== "chromium",
      "Touch injection requires Chromium CDP.",
    );
    if (mobile) await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    if (!mobile) {
      await menu(page, "view");
      await page
        .getByLabel("Ansicht", { exact: true })
        .selectOption("continuous");
      await closeMenu(page);
    }
    await overview(page);
    const session = mobile ? await context.newCDPSession(page) : null;
    const rotate = async (direction: "links" | "rechts") => {
      const button = page.getByRole("button", {
        name: `Seite 90° nach ${direction} drehen`,
        exact: true,
      });
      if (!session) await button.click();
      else {
        const b = (await button.boundingBox())!;
        await session.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 }],
        });
        await session.send("Input.dispatchTouchEvent", {
          type: "touchEnd",
          touchPoints: [],
        });
      }
    };
    const dimensions = () =>
      page
        .getByTestId("page-0")
        .evaluate((el) => [el.style.width, el.style.height]);
    const thumb = page.getByLabel("Miniatur Seite 1", { exact: true });
    await expect(thumb).toHaveAttribute("data-rendered", "true");
    await rotate("rechts");
    await expect.poll(dimensions).toEqual(["400px", "300px"]);
    // Actual pixels must rotate, including after a second turn that keeps width/height.
    const redAt = async (x: number, y: number) =>
      compositedRaster(page, 0, { space: "fraction", points: [{ x, y }] }).then(
        ({ colors: [pixel] }) => pixel.slice(0, 3),
      );
    await expect.poll(() => redAt(0.15, 0.5)).toEqual([255, 0, 0]);
    await expect
      .poll(() =>
        thumb.evaluate((el) => [
          (el as HTMLCanvasElement).width,
          (el as HTMLCanvasElement).height,
        ]),
      )
      .toEqual([90, 68]);
    await rotate("rechts");
    await expect.poll(dimensions).toEqual(["300px", "400px"]);
    await expect.poll(() => redAt(0.5, 0.15)).toEqual([255, 0, 0]);
    await closeMenu(page);
    await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
    await expect.poll(dimensions).toEqual(["400px", "300px"]);
    await expect.poll(() => redAt(0.15, 0.5)).toEqual([255, 0, 0]);
    await page
      .getByRole("button", { name: "Wiederholen", exact: true })
      .click();
    await expect.poll(dimensions).toEqual(["300px", "400px"]);
    await overview(page);
    await rotate("links");
    await expect.poll(dimensions).toEqual(["400px", "300px"]);
    await expect.poll(() => redAt(0.15, 0.5)).toEqual([255, 0, 0]);
    await page.screenshot({
      path: `artifacts/rotation-${mobile ? "mobile" : "desktop"}-${browserName}.png`,
    });
    await closeMenu(page);
    // Click the rotated native note and edit it through the ordinary property UI.
    const b = (await page.getByTestId("page-0").boundingBox())!;
    await page.mouse.click(
      b.x + (b.width * 268) / 400,
      b.y + (b.height * 132) / 300,
    );
    await expect(page.getByTestId("selection-outline")).toHaveCount(1);
    await menu(page, "annotations");
    await page
      .getByLabel("Annotationsinhalt", { exact: true })
      .fill("Rotated note");
    await page.getByRole("button", { name: "Übernehmen", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Übernehmen", exact: true }),
    ).toBeDisabled();
    const file = `artifacts/rotation-${mobile ? "mobile" : "desktop"}-${browserName}.pdf`;
    const saved = await download(page, file);
    expect(saved[0].comments).toEqual(["Rotated note"]);
    const doc = new m.PDFDocument(new Uint8Array(await readFile(file)));
    try {
      expect(doc.findPage(0).get("Rotate").asNumber()).toBe(90);
      expect(doc.findPage(1).get("Rotate").asNumber()).toBe(0);
      const original = new m.PDFDocument(
        new Uint8Array(await readFile("artifacts/pages-main.pdf")),
      );
      try {
        expect(doc.findPage(0).get("Annots", 0, "Rect").asJS()).toEqual(
          original.findPage(0).get("Annots", 0, "Rect").asJS(),
        );
      } finally {
        original.destroy();
      }
    } finally {
      doc.destroy();
    }
    await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles(file);
    await respondToDocumentSwitch(page, true);
    await expect.poll(dimensions).toEqual(["400px", "300px"]);
    await expect.poll(() => redAt(0.15, 0.5)).toEqual([255, 0, 0]);
  });
}

const card = (page: Page, number: number) =>
  page.getByRole("button", { name: `Seite ${number} anzeigen`, exact: true });
const removePages = (page: Page) =>
  page.getByRole("button", { name: "Ausgewählte Seiten löschen" });
const picked = (page: Page) =>
  page
    .locator('.page-card[aria-pressed="true"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-page-id")));

test("range and disjoint selection move together, keep their IDs and undo in one step", async ({
  page,
}) => {
  await open(page);
  await overview(page);
  const original = await ids(page);
  await card(page, 3).click();
  await card(page, 1).click({ modifiers: ["Shift"] });
  await expect.poll(() => picked(page)).toEqual(original);
  await expect(card(page, 3)).toHaveAttribute("aria-current", "page");
  await expect(removePages(page)).toBeDisabled();
  await card(page, 2).click({ modifiers: ["Control"] });
  await expect.poll(() => picked(page)).toEqual([original[0], original[2]]);
  await card(page, 1).click({ modifiers: ["Meta"] });
  await expect.poll(() => picked(page)).toEqual([original[2]]);
  await card(page, 1).click({ modifiers: ["Control"] });
  const first = (await card(page, 1).boundingBox())!,
    third = (await card(page, 3).boundingBox())!;
  await page.mouse.move(first.x + 40, first.y + 20);
  await page.mouse.down();
  await page.mouse.move(third.x + 40, third.y + third.height - 6, {
    steps: 10,
  });
  await expect(page.getByTestId("page-insertion")).toBeVisible();
  await expect(page.locator(".page-card.dragging")).toHaveCount(2);
  await page.mouse.up();
  await expect
    .poll(() => ids(page))
    .toEqual([original[1], original[0], original[2]]);
  await expect.poll(() => picked(page)).toEqual([original[0], original[2]]);
  await closeMenu(page);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Rückgängig", exact: true }),
  ).toBeDisabled();
  await overview(page);
  await expect.poll(() => ids(page)).toEqual(original);
  await page
    .getByRole("button", { name: "Ausgewählte Seiten nach vorne verschieben" })
    .press("Enter");
  await expect
    .poll(() => ids(page))
    .toEqual([original[0], original[2], original[1]]);
  await expect(card(page, 2)).toHaveAttribute("aria-current", "page");
  await page.screenshot({ path: "artifacts/pages-group.png" });
});

test("confirms deletion count, keeps the next page active, undoes, redoes and reopens native pages", async ({
  page,
  browserName,
}) => {
  await open(page);
  await add(page, "artifacts/pages-add.pdf");
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 5");
  const original = await ids(page);
  await card(page, 3).click();
  await card(page, 1).click({ modifiers: ["Control"] });
  await card(page, 4).click({ modifiers: ["Control"] });
  await removePages(page).click();
  await expect(
    page.getByRole("button", { name: "3 Seiten löschen", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Abbrechen", exact: true }).click();
  await expect.poll(() => ids(page)).toEqual(original);
  await removePages(page).click();
  await page
    .getByRole("button", { name: "3 Seiten löschen", exact: true })
    .click();
  await expect.poll(() => ids(page)).toEqual([original[1], original[4]]);
  await expect(card(page, 2)).toHaveAttribute("aria-current", "page");
  await expect.poll(() => picked(page)).toEqual([original[4]]);
  await closeMenu(page);
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await overview(page);
  await expect.poll(() => ids(page)).toEqual(original);
  await closeMenu(page);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  const file = `artifacts/pages-group-delete-${browserName}.pdf`;
  expect(await download(page, file)).toEqual([
    { text: "B", comments: ["Note B"] },
    { text: "E", comments: ["Note E"] },
  ]);
  await page.getByLabel("PDF öffnen", { exact: true }).setInputFiles(file);
  await respondToDocumentSwitch(page, true);
  await overview(page);
  await expect(card(page, 1)).toHaveAttribute("aria-current", "page");
  await removePages(page).click();
  await page
    .getByRole("button", { name: "1 Seite löschen", exact: true })
    .click();
  await expect(page.locator("#pages-menu h2")).toHaveText("Seiten · 1");
  await expect(removePages(page)).toBeDisabled();
});

test("touch selection scrolls natively and drags the group by its grip", async ({
  page,
  context,
  browserName,
}) => {
  test.skip(
    browserName !== "chromium",
    "Touch injection requires Chromium CDP.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "artifacts/pages-many.pdf");
  await overview(page);
  const session = await context.newCDPSession(page);
  const point = async (number: number, grip = false) => {
    const button = card(page, number);
    const b = (await (
      grip ? button.locator(".page-grip") : button
    ).boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
  };
  const touch = (
    type: "touchStart" | "touchMove" | "touchEnd",
    p?: { x: number; y: number; id: number },
  ) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: p ? [p] : [],
    });
  const mode = page.getByRole("button", {
    name: "Mehrfachauswahl",
    exact: true,
  });
  await mode.click();
  const original = await ids(page);
  await touch("touchStart", await point(2));
  await touch("touchEnd");
  await expect(page.getByText("2 ausgewählt", { exact: true })).toBeVisible();
  await page.screenshot({ path: "artifacts/pages-touch-selection.png" });
  const start = await point(2);
  await touch("touchStart", start);
  for (let dy = 20; dy <= 120; dy += 20)
    await touch("touchMove", { ...start, y: start.y - dy });
  await touch("touchEnd");
  await expect
    .poll(() => page.getByTestId("page-list").evaluate((el) => el.scrollTop))
    .toBeGreaterThan(60);
  await expect(page.getByTestId("page-insertion")).toHaveCount(0);
  await expect(page.getByText("2 ausgewählt", { exact: true })).toBeVisible();
  await closeMenu(page);
  await overview(page);
  const grip = await point(1, true);
  const b = (await card(page, 3).boundingBox())!;
  await touch("touchStart", grip);
  await expect(page.getByTestId("page-insertion")).toBeVisible();
  await touch("touchMove", { ...grip, y: b.y + b.height - 5 });
  await touch("touchEnd");
  await expect
    .poll(async () => (await ids(page)).slice(0, 3))
    .toEqual([original[2], original[0], original[1]]);
  expect(await page.locator(".page-card").count()).toBeLessThan(12);
  await closeMenu(page);
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/pages-main.pdf");
  await respondToDocumentSwitch(page, true);
  await overview(page);
  await expect(mode).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("1 ausgewählt", { exact: true })).toBeVisible();
});

test("protected page structure allows selection but disables group edits", async ({
  page,
}) => {
  await open(page, "artifacts/pages-form.pdf");
  await overview(page);
  await card(page, 2).click({ modifiers: ["Shift"] });
  await expect(page.getByText("2 ausgewählt", { exact: true })).toBeVisible();
  await expect(removePages(page)).toBeDisabled();
  await expect(
    page.getByRole("button", {
      name: "Ausgewählte Seiten nach hinten verschieben",
    }),
  ).toBeDisabled();
  await expect(page.locator("#pages-menu")).toContainText("Formular");
});
