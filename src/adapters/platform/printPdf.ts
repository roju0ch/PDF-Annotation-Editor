import { invoke, isTauri } from "@tauri-apps/api/core";
import { downloadPdf, withStagedPdf } from "./savePdf";

export type PrintStatus =
  "preview" | "download-started" | "dialog-opened" | "submitted" | "cancelled";

export async function printPdf(
  getCopy: () => Promise<Uint8Array<ArrayBuffer>>,
  fileName: string,
  pageCount: number,
): Promise<PrintStatus> {
  if (isTauri()) {
    return withStagedPdf(
      await getCopy(),
      fileName,
      async (namespace, token) => {
        const result = await invoke<{ status: string }>(
          `plugin:${namespace}|print_pdf`,
          { token, pageCount },
        );
        if (
          result?.status === "dialog-opened" ||
          result?.status === "submitted" ||
          result?.status === "cancelled" ||
          result?.status === "preview"
        )
          return result.status;
        throw new Error("Die Druckansicht konnte nicht geöffnet werden.");
      },
    );
  }

  if (navigator.pdfViewerEnabled === false) {
    downloadPdf(await getCopy(), fileName);
    return "download-started";
  }

  // Browsers require the tab to open during the actual click or key press.
  // Keep the editor's CSP intact and navigate the whole tab to the PDF viewer.
  const preview = window.open("about:blank", "_blank");
  if (!preview)
    throw new Error(
      "Die Druckansicht wurde blockiert. Bitte Pop-ups für diese Seite erlauben und erneut drucken.",
    );
  let url: string | undefined;
  try {
    preview.opener = null;
    preview.document.title = fileName;
    preview.document.body.textContent = "Druckansicht wird vorbereitet …";
    const bytes = await getCopy();
    if (preview.closed) return "cancelled";
    url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    preview.location.replace(url);
    const previewUrl = url;
    // The viewer may still request pages while a print dialog is open.
    const timer = window.setInterval(() => {
      if (preview.closed) {
        window.clearInterval(timer);
        URL.revokeObjectURL(previewUrl);
      }
    }, 1000);
    return "preview";
  } catch (error) {
    if (url) URL.revokeObjectURL(url);
    preview.close();
    throw error;
  }
}
