import { useState, type RefObject } from "react";
import { PDF_OPEN_MESSAGES } from "../adapters/platform/openPdf";
import { DocumentDialog } from "./DocumentDialog";
import type { AnnotationControls } from "./useAnnotations";

export function usePdfDrop(
  stage: RefObject<HTMLDivElement | null>,
  editor: AnnotationControls,
  {
    generation,
    name,
    page,
    pageCount,
  }: {
    generation: RefObject<number>;
    name: string;
    page: number;
    pageCount: number;
  },
  open: (file: File) => void,
  onError: (message: string) => void,
) {
  const [drop, setDrop] = useState<{
    file: File;
    documentKey: number;
    revision: number;
    page: number;
  } | null>(null);
  const insertBlocked =
    editor.state.insertReadOnly ||
    (editor.formDirty
      ? "Eigenschaften zuerst übernehmen oder verwerfen."
      : null);
  function accept(files: FileList) {
    if (!files.length || document.querySelector("dialog[open]")) return;
    if (files.length !== 1) {
      onError("Bitte jeweils eine einzelne PDF ablegen.");
      return;
    }
    const file = files[0];
    if (editor.busy || editor.gesture.active()) {
      onError(
        "Bitte den laufenden Vorgang abschließen und die PDF erneut ablegen.",
      );
      return;
    }
    if (!pageCount) return void open(file);
    if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
      onError(PDF_OPEN_MESSAGES.badFile);
      return;
    }
    // Hold the same lock as open/save while the user chooses. Native open
    // requests wait, and a second drop cannot replace the pending File.
    if (!editor.beginDocumentChange()) return;
    editor.closeContext();
    onError("");
    setDrop({
      file,
      documentKey: generation.current,
      revision: editor.state.revision,
      page,
    });
  }
  function decideDrop(action: "end" | "after" | "open" | "cancel") {
    if (!drop) return;
    setDrop(null);
    if (drop.documentKey !== generation.current) return;
    // Hand off synchronously to the existing operation and its own edit lock.
    editor.endDocumentChange();
    if (action === "cancel") return;
    if (drop.revision !== editor.state.revision) {
      onError("Das Dokument hat sich geändert. Bitte die PDF erneut ablegen.");
      return;
    }
    if (action === "open") void open(drop.file);
    else if (!insertBlocked)
      void editor.insertPdf(
        drop.file,
        action === "end" ? pageCount : drop.page + 1,
      );
  }
  return {
    accept,
    dialog: drop && (
      <DocumentDialog
        title="PDF hinzufügen oder öffnen?"
        description={
          <>
            <strong>
              <bdi>{drop.file.name}</bdi>
            </strong>
            <br />
            {insertBlocked || (
              <>
                Aktuell ist Seite {drop.page + 1} von {pageCount} in{" "}
                <bdi>{name}</bdi> geöffnet.
              </>
            )}
          </>
        }
        returnFocus={stage}
        onCancel={() => decideDrop("cancel")}
      >
        <div className="pdf-drop-actions">
          <button
            className="primary"
            disabled={!!insertBlocked}
            onClick={() => decideDrop("end")}
          >
            Am Ende anhängen
          </button>
          <button
            disabled={!!insertBlocked}
            onClick={() => decideDrop("after")}
          >
            Nach der aktuellen Seite einfügen
          </button>
          <button onClick={() => decideDrop("open")}>
            Als neues Dokument öffnen
          </button>
          <button className="cancel" onClick={() => decideDrop("cancel")}>
            Abbrechen
          </button>
        </div>
      </DocumentDialog>
    ),
  };
}
