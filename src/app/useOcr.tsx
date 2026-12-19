import { useEffect, useState, type RefObject } from "react";
import { recognize } from "../adapters/ocr/recognize";
import type { PageInfo } from "../adapters/pdf/types";
import type { PdfClient } from "../adapters/pdf/client";
import type { OcrWord } from "../core/annotations/model";
import { DocumentDialog } from "./DocumentDialog";
import type { AnnotationControls } from "./useAnnotations";

type Status =
  { progress: number | undefined } | { message: string } | { words: OcrWord[] };

export function useOcr(
  stage: RefObject<HTMLDivElement | null>,
  client: RefObject<PdfClient | null>,
  editor: AnnotationControls,
  onError: (message: string) => void,
) {
  const [job, setJob] = useState<
    | ({
        controller: AbortController;
        page: number;
        pdf: PdfClient;
        revision: number;
      } & Status)
    | null
  >(null);
  const running = job?.controller;
  useEffect(() => () => running?.abort(), [running]);

  async function start(page: number, info: PageInfo) {
    const pdf = client.current;
    if (
      !pdf ||
      editor.formDirty ||
      editor.draft ||
      editor.state.ocrReadOnly ||
      !editor.beginDocumentChange()
    )
      return;
    document.getElementById("view-menu")?.hidePopover();
    editor.closeContext();
    onError("");
    const controller = new AbortController();
    const { signal } = controller;
    const update = (status: Status) => {
      if (!signal.aborted)
        setJob({
          controller,
          page,
          pdf,
          revision: editor.state.revision,
          ...status,
        });
    };
    update({ progress: undefined });
    try {
      const { ocrImage } = await pdf.request({
        type: "ocr-image",
        page,
        pageId: info.id,
        rotation: info.rotation,
      });
      if (signal.aborted) return;
      const words = await recognize(ocrImage!, signal, (progress) =>
        update({ progress }),
      );
      update(
        words.length
          ? { words }
          : {
              message:
                "Kein Text erkannt. Prüfen Sie, ob die Schrift aufrecht und gut lesbar ist.",
            },
      );
    } catch (error) {
      update({
        message:
          error instanceof Error
            ? error.message
            : "Texterkennung fehlgeschlagen.",
      });
    }
  }

  function finish(words?: OcrWord[]) {
    if (!job || job.controller.signal.aborted) return;
    job.controller.abort();
    setJob(null);
    if (job.pdf !== client.current) return;
    editor.endDocumentChange();
    if (!words) return;
    if (editor.state.revision !== job.revision) {
      onError(
        "Das Dokument hat sich geändert. Bitte die Texterkennung erneut starten.",
      );
      return;
    }
    void editor.edit({ action: "ocr", page: job.page, words });
  }

  return {
    start,
    dialog: job && (
      <DocumentDialog
        title="Text erkennen (OCR)"
        description={
          <>
            <strong>Seite {job.page + 1} · Deutsch</strong>
            <br />
            <span role="status">
              {"progress" in job
                ? "Der Text wird auf diesem Gerät erkannt …"
                : "message" in job
                  ? job.message
                  : "Prüfen Sie den erkannten Text. Nach dem Übernehmen ist die Seite durchsuchbar. Speichern Sie die PDF, um den Text zu behalten."}
            </span>
          </>
        }
        returnFocus={stage}
        onCancel={() => finish()}
      >
        {"progress" in job && (
          <progress
            className="ocr-progress"
            aria-label="Texterkennung"
            max={100}
            value={job.progress}
          />
        )}
        {"words" in job && (
          <div
            className="ocr-preview"
            tabIndex={0}
            aria-label="Erkannter Text"
            role="region"
          >
            {job.words.map(({ text }) => text).join(" ")}
          </div>
        )}
        <div className="document-discard-actions">
          <button onClick={() => finish()}>
            {"message" in job ? "Schließen" : "Abbrechen"}
          </button>
          {"words" in job && (
            <button className="primary" onClick={() => finish(job.words)}>
              Text übernehmen
            </button>
          )}
        </div>
      </DocumentDialog>
    ),
  };
}
