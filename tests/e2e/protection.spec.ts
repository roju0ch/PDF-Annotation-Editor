import { expect, test, type Page } from "@playwright/test";
import { writeFile, readFile } from "node:fs/promises";
import * as m from "mupdf";
import { protectedPlan } from "../protectionFixture";
import { respondToDocumentSwitch } from "./documentSwitch";
import { tool, menu } from "./menus";
import { nativeSaveBridge, state } from "./nativeSaveHarness";
const protectedFile = (
  permissions: number,
  password = "",
  rotation: 0 | 90 = 0,
) => ({
  name: "Plan.pdf",
  mimeType: "application/pdf",
  buffer: Buffer.from(protectedPlan(permissions, password, rotation)),
});
const picker = (page: Page) =>
  page.locator('input[type=file][accept*="pdf"]').first();
const password = (page: Page) =>
  page.getByLabel("Öffnungspasswort", { exact: true });
async function enter(page: Page, value: string) {
  const field = password(page);
  await expect(field).toBeVisible();
  await expect(field).toHaveAttribute("type", "password");
  await field.fill(value);
  await field.press("Enter");
}
async function note(page: Page) {
  await tool(page, "Text", "Sitzungsnotiz");
  await page.getByTestId("page-0").click({ position: { x: 150, y: 170 } });
  await expect(page.locator("footer .edit-status")).toContainText(
    "Ungesicherte",
  );
}
test("wrong password and cancellation keep unsaved edits, retry saves a single encrypted copy", async ({
  page,
}) => {
  await page.goto("");
  await picker(page).setInputFiles("artifacts/fixture.pdf");
  await expect(page.locator(".filename")).toHaveText("fixture.pdf");
  await note(page);
  const file = protectedFile(32 | 16, "reader-test");
  await picker(page).setInputFiles(file);
  await respondToDocumentSwitch(page, true);
  await enter(page, "wrong");
  await expect(page.getByRole("dialog")).toContainText("falsch");
  await expect(password(page)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(page.locator(".filename")).toHaveText("fixture.pdf");
  await expect(page.locator(".annotation-list")).toContainText("Sitzungsnotiz");
  await expect(page.locator("footer .edit-status")).toContainText(
    "Ungesicherte",
  );
  await picker(page).setInputFiles(file);
  await respondToDocumentSwitch(page, true);
  await enter(page, "wrong");
  await expect(page.getByRole("dialog")).toContainText("falsch");
  await enter(page, "reader-test");
  await expect(page.locator(".pdf-access")).toContainText(
    "verschlüsselte Kopie",
  );
  await note(page);
  const pending = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "PDF speichern unter …", exact: true })
    .click();
  const result = await pending;
  expect(result.suggestedFilename()).toBe("Plan_annotiert.pdf");
  await result.saveAs("artifacts/protected-browser.pdf");
  const check = new m.PDFDocument(
    await readFile("artifacts/protected-browser.pdf"),
  );
  try {
    expect(check.needsPassword()).toBe(true);
    expect(check.authenticatePassword("reader-test")).toBeTruthy();
    expect(check.hasPermission("annotate")).toBe(true);
    expect(check.hasPermission("edit")).toBe(false);
    expect(
      check
        .loadPage(0)
        .getAnnotations()
        .some((a) => a.getContents() === "Sitzungsnotiz"),
    ).toBe(true);
  } finally {
    check.destroy();
  }
  expect(
    await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, history.state]),
    ),
  ).not.toContain("reader-test");
});
test("drag drop of a protected source asks for consent, allows cancellation and appends once", async ({
  page,
}) => {
  const path = "artifacts/attachment-password.pdf";
  await writeFile(path, protectedPlan(16, "reader-test"));
  await page.goto("");
  await picker(page).setInputFiles("artifacts/fixture.pdf");
  await expect(page.locator(".sheet")).toHaveCount(3);
  for (const accept of [false, true]) {
    await page.getByTestId("viewport").drop({ files: path });
    await page.getByText("Am Ende anhängen", { exact: true }).click();
    await enter(page, "reader-test");
    const d = page.getByRole("dialog", { name: "Beilage übernehmen?" });
    await expect(d).toContainText("ohne Passwort");
    await d
      .getByRole("button", { name: accept ? "Einfügen" : "Abbrechen" })
      .click();
    await expect(page.locator(".sheet")).toHaveCount(accept ? 4 : 3);
  }
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(3);
  await page.getByRole("button", { name: "Wiederholen", exact: true }).click();
  await expect(page.locator(".sheet")).toHaveCount(4);
  const pending = page.waitForEvent("download");
  await page.keyboard.press("Control+s");
  await (await pending).saveAs("artifacts/protected-import.pdf");
});
test("external open, print-only on a rotated plan, print cancellation and undo", async ({
  page,
}) => {
  const file = protectedFile(4, "reader-test", 90);
  await nativeSaveBridge(
    page,
    "cancelled",
    "macos",
    [
      {
        id: "00000000-0000-4000-8000-000000000001",
        fileName: file.name,
        base64: file.buffer.toString("base64"),
      },
    ],
    undefined,
    1,
  );
  await page.goto("");
  await enter(page, "reader-test");
  await expect(page.locator(".pdf-access")).toContainText("Druckkopie");
  await expect(page.locator("button.export")).toBeDisabled();
  await page.mouse.move(700, 450);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await note(page);
  await tool(page, "Ink");
  await page.mouse.move(570, 475);
  await page.mouse.down();
  await page.mouse.move(745, 500, { steps: 12 });
  await page.mouse.up();
  const print = page.locator(".pdf-access button");
  await print.click();
  const dialog = page.getByRole("dialog", {
    name: "Mit Annotationen als PDF drucken?",
  });
  await expect(dialog).toContainText("nicht einzeln editierbar");
  await dialog.getByText("Abbrechen").click();
  expect((await state(page)).transactions).toHaveLength(0);
  await page.keyboard.press("Meta+p");
  await dialog.getByText("Drucken", { exact: true }).click();
  await expect(page.locator("footer .edit-status")).toContainText(
    "Drucken abgebrochen",
  );
  const snapshot = await state(page);
  expect(snapshot).toMatchObject({
    acknowledgements: 0,
    printCopies: 1,
    workerDirty: true,
  });
  const bytes = Buffer.concat(
    snapshot.transactions[0].chunks.map((s) => Buffer.from(s, "base64")),
  );
  await writeFile("artifacts/protected-print-browser.pdf", bytes);
  const d = new m.PDFDocument(bytes);
  expect(d.loadPage(0).getBounds()).toEqual([0, 0, 480, 360]);
  expect(d.loadPage(0).getAnnotations()).toHaveLength(0);
  d.destroy();
  await page.getByRole("button", { name: "Rückgängig", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Wiederholen", exact: true }),
  ).toBeEnabled();
  await expect(page.locator("footer .edit-status")).toContainText(
    "Ungesicherte",
  );
});
test("no password, no print, no annotation export, session tools remain enabled", async ({
  page,
}) => {
  await page.goto("");
  await picker(page).setInputFiles(protectedFile(0));
  await expect(page.locator(".pdf-access")).toContainText(
    "Drucken sind gesperrt",
  );
  await expect(password(page)).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "PDF durchsuchen" }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Text auswählen", exact: true }),
  ).toBeDisabled();
  await note(page);
  await page.keyboard.press("Control+p");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("button.export")).toBeDisabled();
  await menu(page, "view");
  await expect(page.locator("#print-document")).toBeDisabled();
});

test("external native save sends verified protected bytes under a new name", async ({
  page,
}) => {
  const source = protectedFile(32);
  await nativeSaveBridge(page, "saved", "windows", [
    {
      id: "00000000-0000-4000-8000-000000000002",
      fileName: source.name,
      base64: source.buffer.toString("base64"),
    },
  ]);
  await page.goto("");
  await expect(page.locator(".pdf-access")).toContainText(
    "verschlüsselte Kopie",
  );
  await note(page);
  await page.keyboard.press("Control+s");
  await expect(page.locator("footer .edit-status")).toContainText(
    "PDF gespeichert",
  );
  const snapshot = await state(page);
  expect(snapshot.acknowledgements).toBe(1);
  expect(snapshot.transactions).toHaveLength(1);
  const copy = snapshot.transactions[0];
  expect(copy.sourceId).toBeUndefined();
  expect(copy.fileName).toBe("Plan_annotiert.pdf");
  const bytes = Buffer.concat(copy.chunks.map((s) => Buffer.from(s, "base64")));
  expect(bytes.subarray(0, source.buffer.length).equals(source.buffer)).toBe(
    true,
  );
  const check = new m.PDFDocument(bytes);
  expect(check.getTrailer().get("Encrypt").isNull()).toBe(false);
  expect(check.hasPermission("annotate")).toBe(true);
  expect(check.hasPermission("print")).toBe(false);
  expect(
    check
      .loadPage(0)
      .getAnnotations()
      .some((a) => a.getContents() === "Sitzungsnotiz"),
  ).toBe(true);
  check.destroy();
});
