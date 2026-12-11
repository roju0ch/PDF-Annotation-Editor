import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import * as mupdf from "mupdf";
import { tool } from "./menus";
import { nativeSaveBridge, state } from "./nativeSaveHarness";

const accents = "Grösse ändern – Türöffnung".normalize("NFD");
const pasted =
  "é è ê à â ç ô ï ë œ\nØ ⌀ ± ² ³ ° ≥ ≤ × µ\n« » – — • ’ … €\n中文";
for (const native of [false, true]) {
  test(`Unicode input, composition and paste reach the saved PDF (${native ? "macOS bridge" : "browser"})`, async ({
    page,
    browserName,
  }) => {
    if (native)
      await nativeSaveBridge(page, "saved", "macos", [
        {
          id: "00000000-0000-4000-8000-000000000039",
          fileName: "fixture.pdf",
          base64: (await readFile("artifacts/fixture.pdf")).toString("base64"),
        },
      ]);
    await page.goto("");
    if (!native)
      await page
        .getByLabel("PDF öffnen", { exact: true })
        .setInputFiles("artifacts/fixture.pdf");
    await expect(
      page.getByLabel("PDF-Seite 1", { exact: true }),
    ).toHaveAttribute("data-rendered", "true");
    await tool(page, "FreeText");
    const sheet = page.getByTestId("page-0"),
      box = (await sheet.boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.2);
    const dialog = page.getByRole("dialog", {
      name: "Textkommentar erstellen",
    });
    const input = dialog.getByLabel("Textkommentar", { exact: true });
    await input.fill(pasted);
    await input.press("ControlOrMeta+a");
    await input.press("ControlOrMeta+c");
    await input.fill("");
    await input.pressSequentially("Plan ");
    // Composition Escape belongs to the input method. The synthetic event
    // covers the handler independently of the runner's physical keyboard.
    await input.evaluate((el) => {
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        isComposing: true,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      if (!event.isComposing) throw new Error("Composition flag missing");
      el.dispatchEvent(event);
    });
    await expect(dialog).toBeVisible();
    if (browserName === "chromium") {
      const ime = await page.context().newCDPSession(page);
      await ime.send("Input.imeSetComposition", {
        text: accents,
        selectionStart: accents.length,
        selectionEnd: accents.length,
      });
      await expect(input).toHaveValue("Plan " + accents);
      await ime.send("Input.insertText", { text: accents });
      await ime.detach();
    } else {
      await page.keyboard.insertText(accents);
    }
    await input.press("Enter");
    await input.press("ControlOrMeta+v");
    const contents = "Plan " + accents + "\n" + pasted;
    await expect(input).toHaveValue(contents);
    await page.keyboard.insertText("😀");
    const ok = dialog.getByRole("button", { name: "OK", exact: true });
    await ok.click();
    await expect(dialog.getByRole("alert")).toContainText("U+1F600");
    await expect(input).toHaveValue(contents + "😀");
    await input.press("End");
    await input.press("Backspace");
    await expect(input).toHaveValue(contents);
    await ok.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".annotation-list button")).toHaveCount(2);
    const path = `artifacts/unicode-${native ? "bridge" : "browser"}-${browserName}.pdf`;
    if (native) {
      await page
        .getByRole("button", { name: "PDF speichern unter …", exact: true })
        .click();
      await expect
        .poll(async () => (await state(page)).acknowledgements)
        .toBe(1);
      const transfer = (await state(page)).transactions.at(-1)!;
      await writeFile(
        path,
        Buffer.concat(transfer.chunks.map((s) => Buffer.from(s, "base64"))),
      );
    } else {
      const downloading = page.waitForEvent("download");
      await page
        .getByRole("button", { name: "PDF herunterladen", exact: true })
        .click();
      await (await downloading).saveAs(path);
    }
    const pdf = new mupdf.PDFDocument(await readFile(path)),
      p = pdf.loadPage(0);
    try {
      const comment = p
        .getAnnotations()
        .find((a) => a.getType() === "FreeText")!;
      expect(comment.getContents()).toBe(contents);
      const list = comment.toDisplayList(),
        text = list.toStructuredText({});
      try {
        expect(text.asText().replace(/\s/g, "")).toBe(
          contents.normalize("NFC").replace(/\s/g, ""),
        );
      } finally {
        text.destroy();
        list.destroy();
      }
    } finally {
      p.destroy();
      pdf.destroy();
    }
  });
}
