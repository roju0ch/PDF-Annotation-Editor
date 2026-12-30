import {
  areaGeometry,
  areaHandleAt,
  dragArea,
  maxAreaPoints,
  polygonError,
  type Area,
  type AreaHandle,
} from "../core/annotations/area";
import {
  calibrate,
  dimensionChain,
  dimensionGeometry,
  dimensionHandles,
  dragDimension,
  placeLine,
  userUnit,
  type DimensionStyle,
  type Dimension,
} from "../core/annotations/dimension";
import {
  connectAnnotationClipboard,
  type AnnotationStore,
} from "../adapters/platform/annotationClipboard";
import { openControlSelector } from "./CompactMenu";
import {
  FREE_TEXT_PREFERENCES_KEY,
  readFreeTextStyle,
  type FreeTextStyle,
} from "../core/annotations/textPreferences";
import { printPdf, type PrintStatus } from "../adapters/platform/printPdf";
import { readClipboardImage } from "../adapters/platform/clipboard";
import {
  usesNativeSave,
  savePdf,
  type PdfFile,
} from "../adapters/platform/savePdf";
import {
  imageInfo,
  imagePlacement,
  rectCorners,
  resizeImage,
  MAX_IMAGE_BYTES,
} from "../core/annotations/image";
import {
  intersectingAnnotations,
  selectionRect,
  selectionBounds,
  touchesAnnotation,
} from "../core/annotations/selection";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type SetStateAction,
} from "react";
import type { AskPdfAccess } from "./PdfAccessDialog";
import type { PdfClient } from "../adapters/pdf/client";
import type { PageInfo } from "../adapters/pdf/types";
import {
  inverse,
  toWorld,
  transform,
  type Point,
  type View,
} from "../core/viewport";
import type {
  Annotation,
  AnnotationCommand,
  FieldChange,
  AnnotationKind,
  AnnotationPatch,
  EditorState,
  PdfRect,
} from "../core/annotations/model";
export type Tool =
  | "pdfText"
  | "select"
  | "marquee"
  | "dimension"
  | "Ink"
  | "Text"
  | "FreeText"
  | "erase";
type SaveOptions = { fileName?: string; replaceOriginal?: boolean };
export type Draft = {
  page: number;
  points: Point[];
  /** For multi-click dimensions, points are fixed and the cursor is tentative. */
  cursor?: Point;
  measurePhase?: "chain" | "offset" | "area";
  areaHandle?: AreaHandle;
  kind: Exclude<Tool, "pdfText"> | "resize";
  corner?: number;
  ids?: number[];
  annotation?: Annotation;
};
export function resizeDrag(d: Draft) {
  const start = d.points[0],
    end = d.points.at(-1)!;
  return {
    corner: d.corner!,
    offset: { x: end.x - start.x, y: end.y - start.y },
  };
}
export function resizedImageRect(d: Draft) {
  const { corner, offset } = resizeDrag(d);
  const rect = d.annotation!.rect,
    at = rectCorners(rect)[corner];
  return resizeImage(rect, corner, { x: at.x + offset.x, y: at.y + offset.y });
}
const empty: EditorState = {
  revision: 0,
  textRevision: 0,
  dirty: false,
  canUndo: false,
  canRedo: false,
  canPrint: false,
  ocrReadOnly: null,
  readOnly: null,
};
export type AnnotationContext = {
  mode: "selection" | "blank";
  screen: Point;
  page: number;
  point: Point;
};
type FreeTextDraft = {
  page: number;
  point: Point;
  contents: string;
  error: string;
  annotation?: Annotation;
  style?: FreeTextStyle;
};
function textEditPatch(
  value: FreeTextDraft,
  style: FreeTextStyle,
): AnnotationPatch {
  const item = value.annotation;
  if (!item) return {};
  const background = style.transparent ? null : style.backgroundColor;
  return {
    ...(value.contents !== item.contents ? { contents: value.contents } : {}),
    ...(style.color !== item.color ? { color: style.color } : {}),
    ...(item.type === "FreeText" && style.fontSize !== item.fontSize
      ? { fontSize: style.fontSize }
      : {}),
    ...(item.type === "FreeText" &&
    background !== (item.backgroundColor ?? null)
      ? { backgroundColor: background }
      : {}),
  };
}
type Layout = {
  box: Point;
  view: View;
  pages: PageInfo[];
  tops: number[];
  continuous: boolean;
  page: number;
};
export function useAnnotations(
  client: RefObject<PdfClient | null>,
  layout: Layout,
  file: PdfFile,
  onSaved: (file: PdfFile) => void,
  invalidate: (structural?: boolean) => void,
  onError: (s: string) => void,
  onPagesChange: (pages: PageInfo[], focusPage?: number) => void,
  askPdfAccess: AskPdfAccess,
) {
  const [savedCopy, setSavedCopy] = useState(false);
  const [pendingField, setPendingField] = useState<FieldChange | null>(null);
  const [state, setState] = useState(empty),
    [tool, setTool] = useState<Tool>("select"),
    [items, setItems] = useState<Annotation[]>([]),
    [selection, setSelection] = useState<number[]>([]),
    [draft, setDraft] = useState<Draft | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [color, setColor] = useState("#d22f32"),
    [width, setWidth] = useState(3),
    [fontSize, setFontSize] = useState(14),
    [text, setText] = useState(""),
    [radius, setRadius] = useState(12),
    [formDirty, setFormDirty] = useState(false);
  const [dimensionStyle, setDimensionStyle] = useState<DimensionStyle>({
    direction: "parallel",
    unit: "m",
    swiss: false,
  });
  const [dimensionMode, setDimensionMode] = useState<
    "single" | "chain" | "area"
  >("single");
  const [referenceMM, setReferenceMM] = useState<number | null>(null);
  const [scaleInfo, setScaleInfo] = useState<{
    pageId: number;
    revision: number;
    value: number;
  } | null>(null);
  const pageId = layout.pages[layout.page]?.id;
  const pageScale =
    scaleInfo?.pageId === pageId && scaleInfo?.revision === state.revision
      ? scaleInfo.value
      : null;
  const [freeTextStyle, setFreeTextStyle] = useState(readFreeTextStyle);
  const [freeTextDraft, setFreeTextDraft] = useState<FreeTextDraft | null>(
    null,
  );
  const freeTextRef = useRef<FreeTextDraft | null>(null);
  const editError = useRef<string | null>(null);
  useEffect(() => {
    // Do not persist invalid intermediate numeric input or any document text.
    if (
      !Number.isFinite(freeTextStyle.fontSize) ||
      freeTextStyle.fontSize < 6 ||
      freeTextStyle.fontSize > 96
    )
      return;
    try {
      localStorage.setItem(
        FREE_TEXT_PREFERENCES_KEY,
        JSON.stringify(freeTextStyle),
      );
    } catch {
      // Preferences still work for this session when storage is unavailable.
    }
  }, [freeTextStyle]);
  const showFreeText = useCallback((value: FreeTextDraft | null) => {
    freeTextRef.current = value;
    setFreeTextDraft(value);
  }, []);
  const [contextMenu, setContextMenu] = useState<AnnotationContext | null>(
    null,
  );
  const [pendingInk, setPendingInk] = useState<
    {
      id: number;
      draft: Draft;
      color: string;
      width: number;
      revision: number | null;
    }[]
  >([]);
  const nextPendingInk = useRef(0);
  const displayedRevision = useRef<number | null>(null);
  const displayed = useCallback((revision: number) => {
    // New edit sequence IDs increase even after undo; old raster replies must
    // not remove feedback for a later stroke that has already committed.
    displayedRevision.current = Math.max(
      displayedRevision.current ?? -1,
      revision,
    );
    setPendingInk((items) =>
      items.filter(
        (item) => item.revision === null || item.revision > revision,
      ),
    );
  }, []);
  const [hasClipboard, setHasClipboard] = useState(false);
  const clipboard = useRef<AnnotationStore | null>(null);
  useEffect(() => {
    const connect = () => {
      if (clipboard.current) return;
      const store = connectAnnotationClipboard(() => {
        if (clipboard.current === store) setHasClipboard(true);
      });
      clipboard.current = store;
    };
    const disconnect = () => {
      clipboard.current?.close();
      clipboard.current = null;
      setHasClipboard(false);
    };
    connect();
    window.addEventListener("pagehide", disconnect);
    window.addEventListener("pageshow", connect);
    return () => {
      window.removeEventListener("pagehide", disconnect);
      window.removeEventListener("pageshow", connect);
      disconnect();
    };
  }, []);
  const imageInput = useRef<HTMLInputElement>(null);
  const imageDestination = useRef<{
    page: number;
    point: Point;
    epoch: number;
  } | null>(null);
  const contextRef = useRef<AnnotationContext | null>(null);
  const lastPointer = useRef<Point | null>(null);
  const clipboardActions = useRef({
    selectAll: () => {},
    copy: (_cut: boolean) => {
      void _cut;
    },
    paste: (_image?: Blob) => {
      void _image;
    },
    closeContext: () => {},
  });
  const lock = useRef(false),
    epoch = useRef(0),
    draftRef = useRef<Draft | null>(null),
    current = useRef({
      layout,
      items,
      selection,
      tool,
      color,
      width,
      fontSize,
      text,
      radius,
      state,
      formDirty,
    });
  useLayoutEffect(() => {
    current.current = {
      layout,
      items,
      selection,
      tool,
      color,
      width,
      fontSize,
      text,
      radius,
      state,
      formDirty,
    };
  }, [
    layout,
    items,
    selection,
    tool,
    color,
    width,
    fontSize,
    text,
    radius,
    state,
    formDirty,
  ]);
  const showDraft = useCallback((d: Draft | null) => {
    draftRef.current = d;
    setDraft(d);
  }, []);
  const undoPoint = useCallback(() => {
    const d = draftRef.current;
    if (!d?.measurePhase) return;
    const points =
      d.measurePhase === "offset" ? d.points : d.points.slice(0, -1);
    setNotice("");
    showDraft(
      points.length
        ? {
            ...d,
            points,
            measurePhase: d.measurePhase === "area" ? "area" : "chain",
            cursor: undefined,
          }
        : null,
    );
  }, [showDraft]);
  function finishPoints() {
    const d = draftRef.current;
    if (d?.measurePhase === "area") {
      finishArea(d);
      return;
    }
    if (d?.measurePhase !== "chain") return;
    if (d.points.length < 2) {
      setNotice("Mindestens zwei Punkte setzen.");
      return;
    }
    setNotice("");
    const cursor = lastPointer.current
      ? locate(lastPointer.current, d.page)?.point
      : undefined;
    showDraft({ ...d, measurePhase: "offset", cursor });
  }
  useLayoutEffect(() => {
    setReferenceMM(null);
    if (tool === "dimension") setNotice("");
    if (draftRef.current?.kind === "dimension") showDraft(null);
  }, [pageId, tool, showDraft]);
  const reset = useCallback((next: EditorState = empty) => {
    setReferenceMM(null);
    setScaleInfo(null);
    epoch.current++;
    contextRef.current = null;
    imageDestination.current = null;
    lastPointer.current = null;
    setContextMenu(null);
    freeTextRef.current = null;
    setFreeTextDraft(null);
    editError.current = null;
    setSavedCopy(false);
    setPendingField(null);
    setState(next);
    setItems([]);
    setSelection([]);
    setDraft(null);
    setPendingInk([]);
    displayedRevision.current = null;
    draftRef.current = null;
    setNotice("");
    setTool("select");
    setFormDirty(false);
    lock.current = false;
    setBusy(false);
  }, []);
  // A replacement PDF is parsed in its own worker while the current document
  // stays intact. Reuse the edit/save lock so no mutation can race that commit.
  const beginDocumentChange = useCallback(() => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    return true;
  }, []);
  const endDocumentChange = useCallback(() => {
    lock.current = false;
    setBusy(false);
  }, []);
  useEffect(() => {
    const c = client.current;
    if (!c || !layout.pages.length) return;
    let cancelled = false;
    c.request({ type: "list", page: layout.page })
      .then((r) => {
        if (!cancelled) {
          setScaleInfo({
            pageId: layout.pages[layout.page].id,
            revision: r.editor!.revision,
            value: r.pageScale!,
          });
          setItems(r.annotations!);
          setSelection((ids) =>
            ids.filter((id) => r.annotations!.some((a) => a.id === id)),
          );
          setState(r.editor!);
        }
      })
      .catch((e) => {
        if (!cancelled) onError(String(e.message));
      });
    return () => {
      cancelled = true;
    };
  }, [client, layout.page, layout.pages, state.revision, onError]);
  // Post each input immediately to the same FIFO worker as export. Do not
  // take the modal edit lock between keystrokes or discard rapid typing.
  function changeField(command: FieldChange) {
    const c = client.current;
    if (!c || lock.current || current.current.formDirty) return;
    const token = epoch.current;
    setPendingField(command);
    setSelection([]);
    setNotice("");
    void c
      .request({ type: "edit", command })
      .then((r) => {
        if (token === epoch.current) setState(r.editor!);
      })
      .catch((e) => {
        if (token === epoch.current)
          onError(e instanceof Error ? e.message : "Eingabe fehlgeschlagen.");
      })
      .finally(() => {
        if (token === epoch.current)
          setPendingField((p) => (p === command ? null : p));
      });
  }
  const edit = useCallback(
    async (command: AnnotationCommand, allowFreeTextDialog = false) => {
      const c = client.current;
      if (
        !c ||
        lock.current ||
        (freeTextRef.current !== null && !allowFreeTextDialog) ||
        (current.current.formDirty && command.action !== "update")
      )
        return;
      if (draftRef.current?.measurePhase) {
        if (command.action === "undo") {
          undoPoint();
          return;
        }
        if (command.action === "redo") return;
      }
      const token = epoch.current;
      editError.current = null;
      if (draftRef.current) showDraft(null);
      if (!["create", "create-image", "paste"].includes(command.action))
        setPendingInk([]);
      lock.current = true;
      setBusy(true);
      setNotice("");
      try {
        let r = await c.request({ type: "edit", command });
        let password: string | undefined;
        while (r.challenge && command.action === "insert-pdf") {
          const confirmProtection = r.challenge === "protection";
          const answer = await askPdfAccess(
            confirmProtection
              ? "protection"
              : password === undefined
                ? "password"
                : "retry",
          );
          if (answer === null || token !== epoch.current) return;
          if (!confirmProtection) password = answer;
          r = await c.request({
            type: "edit",
            command,
            password,
            confirmed: confirmProtection,
          });
        }
        if (token !== epoch.current) return;
        setState(r.editor!);
        if (r.pages) {
          setReferenceMM(null);
          setPendingInk([]);
          setItems([]);
          setSelection([]);
          showDraft(null);
          contextRef.current = null;
          setContextMenu(null);
          onPagesChange(r.pages, r.focusPage);
        } else if (
          command.action === "create" ||
          command.action === "create-area" ||
          command.action === "create-dimension" ||
          command.action === "create-dimension-chain" ||
          command.action === "create-image"
        )
          setSelection([]);
        else if (command.action === "move") setSelection(command.ids);
        else if (command.action !== "undo" && command.action !== "redo")
          setSelection(
            Array.isArray(r.selected)
              ? r.selected
              : r.selected == null
                ? []
                : [r.selected],
          );
        setFormDirty(false);
        invalidate(!!r.pages);
        return r;
      } catch (e) {
        if (token === epoch.current) {
          editError.current =
            e instanceof Error ? e.message : "Bearbeitung fehlgeschlagen.";
          onError(editError.current);
        }
      } finally {
        if (token === epoch.current) {
          lock.current = false;
          setBusy(false);
        }
      }
    },
    [
      askPdfAccess,
      client,
      invalidate,
      onError,
      onPagesChange,
      showDraft,
      undoPoint,
    ],
  );
  async function insertPdf(file: File, at: number) {
    if (
      lock.current ||
      current.current.formDirty ||
      current.current.state.insertReadOnly
    )
      return;
    const token = epoch.current;
    lock.current = true;
    setBusy(true);
    onError("");
    try {
      if (file.size < 5 || file.size > 100 * 1024 * 1024)
        throw new Error("Bitte eine PDF bis 100 MB hinzufügen.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (token !== epoch.current) return;
      lock.current = false;
      const result = await edit({
        action: "insert-pdf",
        at,
        bytes,
        name: file.name,
      });
      if (result) {
        const hints = [result.importNotice];
        if (result.editor?.partiallyTagged)
          hints.push(
            "Die Tags für Screenreader sind möglicherweise unvollständig.",
          );
        setNotice(
          "PDF hinzugefügt. " +
            (hints.filter(Boolean).join(" ") ||
              "Rückgängig entfernt alle eingefügten Seiten gemeinsam."),
        );
      }
      return !!result;
    } catch (error) {
      if (token === epoch.current)
        onError(
          error instanceof Error
            ? error.message
            : "PDF konnte nicht hinzugefügt werden.",
        );
    } finally {
      if (token === epoch.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  const print = useCallback(async () => {
    const c = client.current;
    if (
      !c ||
      lock.current ||
      !current.current.state.canPrint ||
      current.current.formDirty ||
      draftRef.current ||
      freeTextRef.current ||
      document.querySelector("dialog[open]")
    )
      return;
    const token = epoch.current;
    lock.current = true;
    setBusy(true);
    setNotice("");
    onError("");
    document
      .querySelectorAll<HTMLElement>(".compact-menu:popover-open")
      .forEach((menu) => menu.hidePopover());
    try {
      if (
        (current.current.state.encrypted || current.current.state.readOnly) &&
        (await askPdfAccess("print")) === null
      )
        return;
      const status = await printPdf(
        async () => {
          const reply = await c.request({ type: "print-copy" });
          if (!reply.bytes || client.current !== c || token !== epoch.current)
            throw new Error("Der Druckvorgang wurde unterbrochen.");
          return reply.bytes;
        },
        current.current.state.encrypted || current.current.state.readOnly
          ? file.fileName.replace(/\.pdf$/i, "") + "_Druck.pdf"
          : file.fileName,
        current.current.layout.pages.length,
      );
      const messages: Record<PrintStatus, string> = {
        preview: "Druckkopie geöffnet. In der PDF-Ansicht „Drucken“ wählen.",
        "download-started":
          "Download der Druckkopie gestartet. Die Datei in einem PDF-Programm öffnen und drucken.",
        "dialog-opened": "Druckdialog geöffnet.",
        submitted: "Druckauftrag übergeben.",
        cancelled: "Drucken abgebrochen.",
      };
      if (token === epoch.current) setNotice(messages[status]);
    } catch (error) {
      if (token === epoch.current)
        onError(
          error instanceof Error
            ? error.message
            : "Die PDF konnte nicht gedruckt werden.",
        );
    } finally {
      if (token === epoch.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }, [askPdfAccess, client, file.fileName, onError]);
  const saveName =
    state.encrypted && !savedCopy
      ? file.fileName.replace(/\.pdf$/i, "") + "_annotiert.pdf"
      : file.fileName;
  const save = useCallback(
    async (options?: SaveOptions) => {
      const c = client.current;
      if (
        !c ||
        lock.current ||
        current.current.state.readOnly ||
        current.current.state.canExport === false
      )
        return;
      if (draftRef.current?.kind === "dimension") {
        onError("Bitte die Bemassung zuerst platzieren oder abbrechen.");
        return;
      }
      if (freeTextRef.current) {
        onError("Bitte den Textkommentar zuerst bestätigen oder abbrechen.");
        return;
      }
      if (current.current.formDirty) {
        onError("Bitte die Eigenschaften zuerst übernehmen oder verwerfen.");
        return;
      }
      const token = epoch.current;
      lock.current = true;
      setBusy(true);
      setNotice(usesNativeSave() ? "PDF speichern …" : "");
      onError("");
      let savedFileName: string | null = null;
      try {
        const r = await c.request({ type: "export" });
        if (token !== epoch.current) return;
        const result = await savePdf(
          r.bytes!,
          options?.fileName ?? saveName,
          current.current.state.encrypted ? undefined : file.sourceId,
          !current.current.state.encrypted && options?.replaceOriginal,
        );
        if (token !== epoch.current) return;
        if (result.status === "cancelled") {
          setNotice(
            r.editor!.dirty
              ? "Speichern abgebrochen. Änderungen bleiben ungesichert."
              : "Speichern abgebrochen.",
          );
          return;
        }
        if (result.status === "download-started") {
          setNotice(
            "PDF-Download gestartet. Bitte die heruntergeladene Datei prüfen.",
          );
          return;
        }
        savedFileName = result.fileName;
        setSavedCopy(true);
        onSaved({ fileName: result.fileName, sourceId: result.sourceId });
        const ack = await c.request({
          type: "ack-export",
          revision: r.editor!.revision,
        });
        if (token !== epoch.current) return;
        setState(ack.editor!);
        setNotice(`PDF gespeichert: ${result.fileName}`);
      } catch (e) {
        if (token === epoch.current) {
          if (savedFileName) {
            setNotice(`PDF gespeichert: ${savedFileName}`);
            onError(
              "Die PDF wurde gespeichert, aber die App konnte den Bearbeitungsstatus nicht aktualisieren. Bitte die gespeicherte Datei öffnen und prüfen.",
            );
          } else {
            setNotice("");
            onError(e instanceof Error ? e.message : "Export fehlgeschlagen.");
          }
        }
      } finally {
        if (token === epoch.current) {
          lock.current = false;
          setBusy(false);
        }
      }
    },
    [client, file, onError, onSaved, saveName],
  );
  const closeContext = useCallback(() => {
    contextRef.current = null;
    setContextMenu(null);
  }, []);
  const editContext = useCallback(() => {
    const cur = current.current;
    const context = contextRef.current;
    if (
      !context ||
      context.mode !== "selection" ||
      cur.tool !== "select" ||
      lock.current ||
      cur.formDirty ||
      freeTextRef.current ||
      cur.selection.length !== 1
    )
      return;
    const item = cur.items.find(
      (a) =>
        a.id === cur.selection[0] &&
        a.page === context.page &&
        a.editable &&
        (a.type === "FreeText" || a.type === "Text"),
    );
    if (!item || item.page !== cur.layout.page) return;
    showDraft(null);
    closeContext();
    showFreeText({
      page: item.page,
      point: context.point,
      contents: item.contents,
      error: "",
      annotation: item,
      style: {
        color: item.color,
        backgroundColor: item.backgroundColor ?? "#fff6a5",
        transparent: item.backgroundColor == null,
        fontSize: item.fontSize,
      },
    });
  }, [closeContext, showDraft, showFreeText]);
  const cancelFreeText = useCallback(() => {
    if (lock.current || !freeTextRef.current) return;
    showFreeText(null);
    showDraft(null);
    setTool("select");
  }, [showDraft, showFreeText]);
  const escape = useCallback(
    (event?: KeyboardEvent) => {
      if (freeTextRef.current) {
        // A submitted native operation cannot be cancelled mid-transaction.
        // Consume Escape during that brief interval without losing its text.
        cancelFreeText();
        return true;
      }
      if (contextRef.current) {
        closeContext();
        return true;
      }
      const target = event?.target;
      if (
        current.current.formDirty ||
        (target instanceof HTMLElement &&
          target.closest(
            "input,textarea,select,[contenteditable]:not([contenteditable=false])",
          ))
      )
        return false;
      if (draftRef.current?.measurePhase) setNotice("");
      showDraft(null);
      if (current.current.tool === "select") setSelection([]);
      setTool("select");
      return true;
    },
    [cancelFreeText, closeContext, showDraft],
  );
  const setFreeTextContents = useCallback(
    (contents: string) => {
      const value = freeTextRef.current;
      if (!value || lock.current) return;
      showFreeText({ ...value, contents: contents.slice(0, 10000), error: "" });
    },
    [showFreeText],
  );
  function setFreeTextDialogStyle(update: SetStateAction<FreeTextStyle>) {
    const value = freeTextRef.current;
    if (!value || lock.current) return;
    if (value.annotation) {
      const style = value.style!;
      showFreeText({
        ...value,
        style: typeof update === "function" ? update(style) : update,
        error: "",
      });
    } else {
      setFreeTextStyle(update);
      if (value.error) showFreeText({ ...value, error: "" });
    }
  }
  async function confirmFreeText() {
    const value = freeTextRef.current;
    if (!value || lock.current) return;
    const style = value.style ?? freeTextStyle;
    const original = value.annotation;
    const validFont =
      original?.type === "Text" ||
      (original && style.fontSize === original.fontSize) ||
      (Number.isFinite(style.fontSize) &&
        style.fontSize >= 6 &&
        style.fontSize <= 96);
    if (
      ((!original || (original.type === "FreeText" && original.autoSize)) &&
        !value.contents.trim()) ||
      value.contents.length > 10000 ||
      !validFont
    )
      return;
    const patch = original ? textEditPatch(value, style) : null;
    if (patch && !Object.keys(patch).length) {
      showFreeText(null);
      return;
    }
    const token = epoch.current;
    showFreeText({ ...value, error: "" });
    const result = await edit(
      original
        ? {
            action: "update",
            page: value.page,
            id: original.id,
            patch: patch!,
          }
        : {
            action: "create",
            page: value.page,
            kind: "FreeText",
            anchor: value.point,
            rect: [
              value.point.x,
              value.point.y,
              value.point.x + 0.01,
              value.point.y + 0.01,
            ],
            contents: value.contents,
            color: style.color,
            backgroundColor: style.transparent ? null : style.backgroundColor,
            fontSize: style.fontSize,
            width: 1,
            autoSize: true,
          },
      true,
    );
    if (token !== epoch.current) return;
    if (result) showFreeText(null);
    else
      showFreeText({
        ...value,
        error:
          editError.current ??
          (original
            ? "Die Annotation konnte nicht geändert werden. Bitte erneut versuchen."
            : "Der Textkommentar konnte nicht erstellt werden. Bitte erneut versuchen."),
      });
  }
  const copySelection = useCallback(
    async (cut = false) => {
      const cur = current.current,
        c = client.current,
        store = clipboard.current;
      if (
        !c ||
        !store ||
        lock.current ||
        cur.formDirty ||
        !cur.selection.length
      )
        return;
      const ids = cur.selection.filter((id) =>
        cur.items.some(
          (a) =>
            a.id === id &&
            a.page === cur.layout.page &&
            a.editable &&
            a.copyable !== false,
        ),
      );
      if (ids.length !== cur.selection.length) return;
      showDraft(null);
      closeContext();
      // Mark an explicit annotation copy in the native clipboard so an old
      // screenshot cannot override it on the next native paste event. PDF data
      // remains in memory. A synchronous copy event avoids an async permission read.
      let marked = false;
      const mark = (event: ClipboardEvent) => {
        event.clipboardData?.setData(
          "application/x-pdf-annotation-editor",
          "internal",
        );
        event.clipboardData?.setData("text/plain", "");
        event.preventDefault();
        marked = !!event.clipboardData;
      };
      document.addEventListener("copy", mark);
      try {
        marked = document.execCommand("copy") && marked;
      } catch {
        marked = false;
      } finally {
        document.removeEventListener("copy", mark);
      }
      const token = epoch.current;
      lock.current = true;
      setBusy(true);
      try {
        const page = cur.layout.page;
        await store.copy(async () => {
          const r = await c.request({ type: "copy", page, ids });
          return r.clipboard!;
        }, marked);
        if (token !== epoch.current || clipboard.current !== store) return;
        if (cut) {
          const r = await c.request({
            type: "edit",
            command: { action: "delete-many", page, ids },
          });
          if (token !== epoch.current) return;
          setState(r.editor!);
          setPendingInk([]);
          setSelection([]);
          invalidate();
        }
        setNotice(
          `${ids.length} ${ids.length === 1 ? "Markierung" : "Markierungen"} ${cut ? "ausgeschnitten" : "kopiert"}.${store.hint ? " " + store.hint : ""}`,
        );
      } catch (e) {
        if (token === epoch.current)
          onError(e instanceof Error ? e.message : "Kopieren fehlgeschlagen.");
      } finally {
        if (token === epoch.current) {
          lock.current = false;
          setBusy(false);
        }
      }
    },
    [client, closeContext, invalidate, onError, showDraft],
  );
  const deleteSelection = useCallback(() => {
    const cur = current.current;
    if (
      lock.current ||
      cur.formDirty ||
      !cur.selection.length ||
      !cur.selection.every((id) =>
        cur.items.some(
          (a) => a.id === id && a.page === cur.layout.page && a.editable,
        ),
      )
    )
      return false;
    showDraft(null);
    closeContext();
    void edit({
      action: "delete-many",
      page: cur.layout.page,
      ids: cur.selection,
    }).then((result) => {
      if (result)
        setNotice(
          `${cur.selection.length} ${cur.selection.length === 1 ? "Markierung" : "Markierungen"} gelöscht.`,
        );
    });
    return true;
  }, [closeContext, edit, showDraft]);
  const selectAll = useCallback(() => {
    const cur = current.current;
    if (lock.current || cur.formDirty) return;
    showDraft(null);
    closeContext();
    setTool("select");
    setSelection(
      cur.items
        .filter((a) => a.page === cur.layout.page && a.editable)
        .map((a) => a.id),
    );
  }, [closeContext, showDraft]);
  function insertionTarget() {
    const cur = current.current;
    const at =
      contextRef.current ??
      (lastPointer.current ? locate(lastPointer.current) : null);
    return at?.page === cur.layout.page
      ? at
      : locate(
          { x: cur.layout.box.x / 2, y: cur.layout.box.y / 2 },
          cur.layout.page,
        );
  }
  async function insertImage(
    load: () => Promise<Blob>,
    destination = insertionTarget(),
    token = epoch.current,
  ) {
    const cur = current.current;
    if (
      !destination ||
      lock.current ||
      cur.formDirty ||
      token !== epoch.current
    )
      return;
    showDraft(null);
    closeContext();
    const info = cur.layout.pages[destination.page];
    lock.current = true;
    setBusy(true);
    try {
      const file = await load();
      if (file.size > MAX_IMAGE_BYTES)
        throw new Error("Das Bild ist größer als 20 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const size = imageInfo(bytes);
      if (
        token !== epoch.current ||
        destination.page !== current.current.layout.page
      )
        return;
      const pt = transform(destination.point, info.pdfToPage);
      const rect = imagePlacement(size.width, size.height, info, {
        x: pt.x - info.origin[0],
        y: pt.y - info.origin[1],
      });
      const corners = rectCorners(rect).map((p) =>
        transform(
          { x: p.x + info.origin[0], y: p.y + info.origin[1] },
          inverse(info.pdfToPage),
        ),
      );
      lock.current = false;
      setTool("select");
      const result = await edit({
        action: "create-image",
        page: destination.page,
        bytes,
        rect: [
          Math.min(...corners.map((p) => p.x)),
          Math.min(...corners.map((p) => p.y)),
          Math.max(...corners.map((p) => p.x)),
          Math.max(...corners.map((p) => p.y)),
        ],
        contents: "",
      });
      if (result)
        setNotice(
          "Bild eingefügt. Zum Skalieren zuerst auswählen und an den Eckgriffen ziehen.",
        );
    } catch (error) {
      if (token === epoch.current)
        onError(
          error instanceof Error
            ? error.message
            : "Bild konnte nicht eingefügt werden.",
        );
    } finally {
      if (token === epoch.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  function chooseImage() {
    const at = insertionTarget();
    if (!at || lock.current || current.current.formDirty) return;
    imageDestination.current = { ...at, epoch: epoch.current };
    closeContext();
    document
      .querySelectorAll<HTMLElement>(".compact-menu:popover-open")
      .forEach((el) => el.hidePopover());
    imageInput.current?.click();
  }
  function imageFile(file: File) {
    const at = imageDestination.current;
    imageDestination.current = null;
    if (at) void insertImage(() => Promise.resolve(file), at, at.epoch);
  }
  function pasteImage() {
    void insertImage(readClipboardImage);
  }
  async function paste(image?: Blob) {
    const cur = current.current,
      store = clipboard.current;
    if (!store || lock.current || cur.formDirty || !cur.layout.pages.length)
      return;
    const target = insertionTarget();
    if (!target) return;
    const token = epoch.current;
    lock.current = true;
    setBusy(true);
    showDraft(null);
    closeContext();
    try {
      const clip = await store.read(!!image);
      if (
        token !== epoch.current ||
        clipboard.current !== store ||
        target.page !== current.current.layout.page
      )
        return;
      lock.current = false;
      if (!clip) {
        if (image)
          await insertImage(() => Promise.resolve(image), target, token);
        return;
      }
      setTool("select");
      const result = await edit({
        action: "paste",
        page: target.page,
        point: target.point,
        clipboard: clip,
      });
      if (Array.isArray(result?.selected)) {
        const count = result.selected.length;
        setNotice(
          count +
            (count === 1 ? " Markierung" : " Markierungen") +
            " eingefügt.",
        );
      }
    } catch (error) {
      if (token === epoch.current)
        onError(
          error instanceof Error ? error.message : "Einfügen fehlgeschlagen.",
        );
    } finally {
      if (token === epoch.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  function selectionContains(point: Point, page: number) {
    const cur = current.current;
    const bounds = selectionBounds(cur.items, page, cur.selection);
    return (
      !!bounds &&
      point.x >= bounds[0] &&
      point.x <= bounds[2] &&
      point.y >= bounds[1] &&
      point.y <= bounds[3]
    );
  }
  function openContext(p: Point, screen: Point) {
    const cur = current.current,
      at = locate(p);
    if (
      cur.tool !== "select" ||
      cur.formDirty ||
      !at ||
      at.page !== cur.layout.page
    )
      return false;
    const inSelection =
      selectionContains(at.point, at.page) ||
      (selectedArea?.area &&
        selectedArea.page === at.page &&
        areaHandleAt(selectedArea.area, at.point, cur.layout.view.scale)
          ?.kind === "vertex");
    // The existing selection takes precedence over empty space or other objects
    // inside its frame. Outside it, ordinary precise hit testing still applies.
    const item = inSelection ? undefined : hit(at.point, at.page);
    if (item && !item.editable) return false;
    if (item && !cur.selection.includes(item.id)) setSelection([item.id]);
    showDraft(null);
    document
      .querySelectorAll<HTMLElement>(".compact-menu:popover-open")
      .forEach((menu) => menu.hidePopover());
    const value: AnnotationContext = {
      mode: inSelection || item ? "selection" : "blank",
      screen,
      ...at,
    };
    if (value.mode === "blank") clipboard.current?.refresh?.();
    contextRef.current = value;
    setContextMenu(value);
    return true;
  }
  useEffect(() => {
    clipboardActions.current = {
      selectAll,
      copy: (cut) => {
        void copySelection(cut);
      },
      paste: (image) => {
        void paste(image);
      },
      closeContext,
    };
  });
  const unsaved =
    pendingField !== null ||
    state.dirty ||
    formDirty ||
    (freeTextDraft !== null &&
      (freeTextDraft.annotation
        ? Object.keys(textEditPatch(freeTextDraft, freeTextDraft.style!))
            .length > 0
        : freeTextDraft.contents.length > 0)) ||
    (draft !== null && draft.kind !== "marquee" && draft.kind !== "select");
  useEffect(() => {
    if (!unsaved && !busy) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved, busy]);
  useEffect(() => {
    let pendingPaste = false;
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      !!target.closest(
        "input:not([type=file]),textarea,select,[contenteditable]:not([contenteditable=false])",
      );
    const nativePaste = (e: ClipboardEvent) => {
      if (
        e.defaultPrevented ||
        current.current.tool === "pdfText" ||
        typing(e.target) ||
        freeTextRef.current ||
        !client.current
      )
        return;
      pendingPaste = false;
      e.preventDefault();
      const file = [...(e.clipboardData?.files ?? [])].find((f) =>
        f.type.startsWith("image/"),
      );
      if (!file && e.clipboardData?.getData("text/plain")) {
        onError(
          "Text oder formatierte Inhalte können noch nicht als Annotation eingefügt werden. Bitte ein PNG-/JPEG-Bild oder kopierte Annotationen verwenden.",
        );
      } else {
        clipboardActions.current.paste(file);
      }
    };
    const keyup = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "v" && pendingPaste) {
        pendingPaste = false;
        if (
          !typing(e.target) &&
          !freeTextRef.current &&
          current.current.tool !== "pdfText"
        )
          clipboardActions.current.paste();
      }
    };
    // A modal can stop propagation before our bubbling shortcuts. Always
    // cancel page printing, even when the document guards reject the request.
    const printKey = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== "p" ||
        e.altKey ||
        e.shiftKey
      )
        return;
      e.preventDefault();
      if (!e.isComposing && !e.repeat) void print();
    };
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (freeTextRef.current) {
        // Keep native textarea editing/clipboard/undo intact; never export the
        // underlying PDF or run annotation shortcuts from inside this dialog.
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s")
          e.preventDefault();
        return;
      }
      if (
        current.current.tool === "pdfText" &&
        (["Delete", "Backspace"].includes(e.key) ||
          ((e.ctrlKey || e.metaKey) &&
            ["a", "c", "x", "v"].includes(e.key.toLowerCase())))
      )
        return;
      if (
        (e.key === "Delete" ||
          (e.key === "Backspace" && /^Mac/i.test(navigator.platform))) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        !e.repeat &&
        !e.isComposing &&
        !typing(e.target) &&
        !draftRef.current &&
        !document.querySelector(openControlSelector) &&
        deleteSelection()
      )
        e.preventDefault();
      if (!(e.ctrlKey || e.metaKey) || !client.current) return;
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
      const isTyping = typing(e.target);
      if (
        !isTyping &&
        !e.altKey &&
        ["a", "c", "x", "v"].includes(e.key.toLowerCase())
      ) {
        const action = e.key.toLowerCase();
        if (action === "v") {
          if (!e.repeat) pendingPaste = true;
          return; // Native paste reads images without an extra clipboard permission.
        }
        e.preventDefault();
        if (e.repeat) return;
        if (action === "a") clipboardActions.current.selectAll();
        if (action === "c" || action === "x")
          clipboardActions.current.copy(action === "x");
        return;
      }
      if (
        !isTyping &&
        !current.current.formDirty &&
        ["z", "y"].includes(e.key.toLowerCase())
      ) {
        e.preventDefault();
        void edit({
          action: e.key.toLowerCase() === "y" || e.shiftKey ? "redo" : "undo",
        });
      }
    };
    window.addEventListener("keydown", printKey, true);
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", keyup);
    window.addEventListener("paste", nativePaste);
    return () => {
      window.removeEventListener("keydown", printKey, true);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("paste", nativePaste);
    };
  }, [client, deleteSelection, edit, print, save, onError]);
  function locatePagePoint(p: Point, forcedPage?: number, clamp = true) {
    const { view, pages, tops, continuous, page } = current.current.layout,
      w = toWorld(p, view);
    const index =
      forcedPage ??
      pages.findIndex(
        (info, i) =>
          (continuous || i === page) &&
          w.x >= 0 &&
          w.x <= info.width &&
          w.y >= tops[i] &&
          w.y <= tops[i] + info.height,
      );
    if (index < 0 || !pages[index]) return null;
    const info = pages[index];
    const local = {
      x:
        (clamp ? Math.max(0, Math.min(info.width, w.x)) : w.x) + info.origin[0],
      y:
        (clamp
          ? Math.max(0, Math.min(info.height, w.y - tops[index]))
          : w.y - tops[index]) + info.origin[1],
    };
    return { page: index, point: local };
  }
  function locate(p: Point, forcedPage?: number, clamp = true) {
    const at = locatePagePoint(p, forcedPage, clamp);
    if (!at) return null;
    const info = current.current.layout.pages[at.page];
    return {
      page: at.page,
      point: transform(at.point, inverse(info.pdfToPage)),
    };
  }
  function hit(point: Point, index: number) {
    return [...current.current.items]
      .reverse()
      .find(
        (a) =>
          a.page === index &&
          touchesAnnotation(a, [
            point.x - 3 / current.current.layout.view.scale,
            point.y - 3 / current.current.layout.view.scale,
            point.x + 3 / current.current.layout.view.scale,
            point.y + 3 / current.current.layout.view.scale,
          ]),
      );
  }
  function dimensionSettings(page: number) {
    const info = layout.pages[page];
    if (!info || !pageScale) return null;
    return {
      ...dimensionStyle,
      rotation: info.rotation,
      userUnit: userUnit(info.pdfToPage),
      scale: pageScale,
    };
  }
  function pendingDimensions(d: Draft): Dimension[] {
    if (d.measurePhase === "area") return [];
    if (d.kind === "resize" && d.annotation?.dimension)
      return [
        dragDimension(d.annotation.dimension, d.corner!, resizeDrag(d).offset),
      ];
    if (d.kind !== "dimension" || !d.points.length || referenceMM !== null)
      return [];
    const settings = dimensionSettings(d.page);
    if (!settings) return [];
    if (d.measurePhase === "offset")
      return dimensionChain(d.points, settings, d.cursor);
    if (d.measurePhase === "chain") {
      if (d.cursor) {
        const tentative = dimensionChain([...d.points, d.cursor], settings);
        if (tentative.length) return tentative;
      }
      return dimensionChain(d.points, settings);
    }
    const dimension = {
      ...settings,
      start: d.points[0],
      end: d.points[1] ?? d.cursor!,
      offset: 0,
    };
    return [
      d.points.length === 2 ? placeLine(dimension, d.cursor!) : dimension,
    ];
  }
  function closesArea(d: Draft) {
    if (d.points.length < 3 || !d.cursor) return false;
    const start = d.points[0];
    const pixels = layout.view.scale * userUnit(layout.pages[d.page].pdfToPage);
    return (
      Math.hypot(start.x - d.cursor.x, start.y - d.cursor.y) * pixels <= 12
    );
  }
  function newArea(d: Draft, points: Point[], scale: number): Area {
    const info = layout.pages[d.page];
    return {
      points,
      scale,
      rotation: info.rotation,
      userUnit: userUnit(info.pdfToPage),
    };
  }
  function pendingArea(d: Draft) {
    let area: Area;
    if (d.measurePhase === "area" && pageScale && d.points.length) {
      const last = d.points.at(-1)!;
      const points =
        d.cursor &&
        (last.x !== d.cursor.x || last.y !== d.cursor.y) &&
        !closesArea(d) &&
        d.points.length < maxAreaPoints
          ? [...d.points, d.cursor]
          : d.points;
      area = newArea(d, points, pageScale);
    } else if (d.areaHandle && d.annotation?.area) {
      area = dragArea(d.annotation.area, d.areaHandle, resizeDrag(d).offset);
    } else return;
    return {
      geometry: areaGeometry(area),
      error: area.points.length >= 3 ? polygonError(area.points) : null,
    };
  }
  function finishArea(d: Draft) {
    const error = polygonError(d.points);
    if (error || !pageScale) {
      setNotice(error ?? "Massstab wird geladen.");
      showDraft({ ...d, cursor: undefined });
      return;
    }
    void edit({
      action: "create-area",
      page: d.page,
      area: newArea(d, d.points, pageScale),
      color,
    });
  }
  function changeArea(item: Annotation, area: Area) {
    const error = polygonError(area.points);
    if (error) setNotice(error);
    else
      void edit({
        action: "update",
        id: item.id,
        page: item.page,
        patch: { area },
      });
  }
  function confirmDimension(d: Draft) {
    const point = d.cursor!;
    if (d.measurePhase === "area") {
      if (closesArea(d)) return finishArea(d);
      if (d.points.length >= maxAreaPoints) {
        setNotice(`Höchstens ${maxAreaPoints} Eckpunkte setzen.`);
      } else if (d.points.some((p) => p.x === point.x && p.y === point.y)) {
        setNotice("Eckpunkt bereits gesetzt.");
      } else {
        showDraft({ ...d, points: [...d.points, point], cursor: undefined });
        return;
      }
      showDraft({ ...d, cursor: undefined });
      return;
    }
    if (!d.points.length) {
      showDraft({ ...d, points: [point] });
      return;
    }
    if (referenceMM !== null) {
      try {
        const scale = calibrate(
          d.points[0],
          point,
          referenceMM,
          userUnit(layout.pages[d.page].pdfToPage),
        );
        setReferenceMM(null);
        void edit({ action: "set-scale", page: d.page, scale });
      } catch {
        setNotice("Ungültige Referenzstrecke. Zweiten Punkt neu setzen.");
        showDraft(d);
      }
      return;
    }
    if (d.measurePhase) {
      const settings = dimensionSettings(d.page);
      if (!settings) return;
      if (d.measurePhase === "offset") {
        void edit({
          action: "create-dimension-chain",
          page: d.page,
          points: d.points,
          placement: point,
          settings,
          color,
        });
        return;
      }
      const points = [...d.points, point];
      if (!dimensionChain(points, settings).length) {
        setNotice("Position bereits gesetzt.");
        showDraft(d);
      } else {
        showDraft({ ...d, points, cursor: undefined });
      }
      return;
    }
    const [dimension] = pendingDimensions(d);
    if (!dimension || !(dimensionGeometry(dimension).mm > 0)) {
      setNotice("Die Messstrecke muss länger als null sein.");
      showDraft(d);
      return;
    }
    setNotice("");
    if (d.points.length === 1)
      showDraft({ ...d, points: [d.points[0], point] });
    else
      void edit({ action: "create-dimension", page: d.page, dimension, color });
  }
  function begin(p: Point, touchSelect?: "tap" | "drag" | "probe-drag") {
    const cur = current.current;
    if (lock.current || cur.formDirty || freeTextRef.current) return false;
    if (cur.tool === "pdfText") return false;
    const canStartOutside =
      cur.tool === "marquee" ||
      (cur.tool === "select" && touchSelect !== "tap");
    const at =
      locate(p) ?? (canStartOutside ? locate(p, cur.layout.page, false) : null);
    // Editing applies to the active page; navigation and other visible pages remain unaffected.
    if (!at || at.page !== cur.layout.page) return false;
    if (cur.tool === "dimension") {
      if (!pageScale) return false;
      const prev = draftRef.current;
      setNotice("");
      if (prev?.kind === "dimension" && prev.page === at.page)
        showDraft({ ...prev, cursor: at.point });
      else
        showDraft({
          page: at.page,
          points: [],
          kind: "dimension",
          cursor: at.point,
          measurePhase:
            dimensionMode !== "single" && referenceMM === null
              ? dimensionMode
              : undefined,
        });
      return true;
    }
    if (cur.tool === "marquee") {
      showDraft({ page: at.page, points: [at.point], kind: "marquee" });
      return true;
    }
    if (cur.tool === "select") {
      const resizable =
        cur.selection.length === 1
          ? cur.items.find(
              (a) =>
                a.id === cur.selection[0] &&
                a.page === at.page &&
                (a.type === "Stamp" ||
                  a.type === "FreeText" ||
                  a.dimension ||
                  a.area) &&
                a.editable,
            )
          : undefined;
      if (resizable?.area) {
        const areaHandle = areaHandleAt(
          resizable.area,
          at.point,
          cur.layout.view.scale,
        );
        if (areaHandle) {
          if (touchSelect === "probe-drag") return true;
          setNotice("");
          if (touchSelect === "tap") {
            if (areaHandle.kind === "insert")
              changeArea(
                resizable,
                dragArea(resizable.area, areaHandle, { x: 0, y: 0 }),
              );
            return false;
          }
          showDraft({
            page: at.page,
            points: [at.point],
            kind: "resize",
            annotation: resizable,
            areaHandle,
          });
          return true;
        }
      } else if (resizable) {
        const matrix = cur.layout.pages[at.page].pdfToPage;
        const pointer = transform(at.point, matrix);
        const handles = resizable.dimension
          ? dimensionHandles(resizable.dimension)
          : rectCorners(resizable.rect);
        const distances = handles.map((p) => {
          const q = transform(p, matrix);
          return (
            Math.hypot(q.x - pointer.x, q.y - pointer.y) * cur.layout.view.scale
          );
        });
        const closest = Math.min(...distances);
        if (closest <= 14) {
          if (touchSelect === "probe-drag") return true;
          if (touchSelect === "tap") return false;
          showDraft({
            page: at.page,
            points: [at.point],
            kind: "resize",
            annotation: resizable,
            corner: distances.indexOf(closest),
          });
          return true;
        }
      }
      const a = hit(at.point, at.page);
      if (touchSelect === "probe-drag") return !!a?.editable;
      if (touchSelect === "tap") {
        if (!a) setSelection([]);
        else if (!cur.selection.includes(a.id)) setSelection([a.id]);
        return false;
      }
      if (touchSelect === "drag" && !a?.editable) return false;
      if (!a) {
        showDraft({ page: at.page, points: [at.point], kind: "marquee" });
        return true;
      }
      const ids = cur.selection.includes(a.id) ? cur.selection : [a.id];
      setSelection(ids);
      if (!a.editable) return false;
      showDraft({
        page: at.page,
        points: [at.point],
        kind: "select",
        ids: ids.filter((id) =>
          cur.items.some(
            (item) => item.id === id && item.editable && item.page === at.page,
          ),
        ),
      });
      return true;
    }
    const a = hit(at.point, at.page);
    if (cur.tool === "erase" && (!a?.editable || a.type !== "Ink"))
      return false;
    showDraft({
      page: at.page,
      points: [at.point],
      kind: cur.tool,
      annotation: a,
    });
    return true;
  }
  function move(p: Point) {
    const d = draftRef.current;
    if (!d) return;
    const at = locate(
      p,
      d.page,
      d.kind !== "select" && d.kind !== "marquee" && d.kind !== "resize",
    );
    if (!at) return;
    if (d.kind === "dimension") {
      if (at.point.x !== d.cursor?.x || at.point.y !== d.cursor?.y)
        showDraft({ ...d, cursor: at.point });
    } else if (d.kind === "Ink") {
      const last = d.points.at(-1)!;
      if (
        d.points.length < 20000 &&
        Math.hypot(last.x - at.point.x, last.y - at.point.y) > 0.2
      )
        showDraft({ ...d, points: [...d.points, at.point] });
    } else showDraft({ ...d, points: [d.points[0], at.point] });
  }
  const previewFreeText = useCallback(
    async (d: Draft) => {
      const { layout, state } = current.current;
      const info = layout.pages[d.page];
      if (!info) return;
      const { view, tops, box } = layout;
      const start = toWorld({ x: 0, y: 0 }, view),
        end = toWorld(box, view);
      const result = await client.current?.request({
        type: "preview-free-text",
        page: d.page,
        annotationId: d.annotation!.id,
        drag: resizeDrag(d),
        revision: state.revision,
        scale: view.scale * (window.devicePixelRatio || 1),
        clip: [
          info.origin[0] + start.x,
          info.origin[1] + start.y - tops[d.page],
          info.origin[0] + end.x,
          info.origin[1] + end.y - tops[d.page],
        ],
      });
      return result?.freeTextFrame;
    },
    [client],
  );
  function finish(pointer?: Point) {
    if (
      pointer &&
      (draftRef.current?.kind === "resize" ||
        draftRef.current?.kind === "dimension")
    )
      move(pointer);
    const d = draftRef.current;
    showDraft(null);
    if (!d) return;
    if (d.kind === "dimension") {
      confirmDimension(d);
      return;
    }
    const cur = current.current,
      start = d.points[0],
      end = d.points.at(-1)!;
    const matrix = cur.layout.pages[d.page].pdfToPage;
    const startDisplay = transform(start, matrix),
      endDisplay = transform(end, matrix);
    const dragged =
      Math.hypot(endDisplay.x - startDisplay.x, endDisplay.y - startDisplay.y) *
        cur.layout.view.scale >
      3;
    if (d.kind === "marquee") {
      setSelection(
        dragged
          ? intersectingAnnotations(
              cur.items,
              d.page,
              selectionRect(start, end),
            )
          : [],
      );
      if (cur.tool === "marquee") setTool("select");
      return;
    }
    if (d.kind === "resize") {
      if (d.areaHandle && d.annotation?.area) {
        if (dragged || d.areaHandle.kind === "insert") {
          const by = dragged ? resizeDrag(d).offset : { x: 0, y: 0 };
          changeArea(
            d.annotation,
            dragArea(d.annotation.area, d.areaHandle, by),
          );
        }
        return;
      }
      if (dragged) {
        const target = { page: d.page, id: d.annotation!.id };
        const [dimension] = pendingDimensions(d);
        if (dimension) {
          if (dimensionGeometry(dimension).mm > 0)
            void edit({ ...target, action: "update", patch: { dimension } });
          else setNotice("Die Messstrecke muss länger als null sein.");
          return;
        }
        void edit(
          d.annotation!.type === "FreeText"
            ? { ...target, action: "resize-free-text", drag: resizeDrag(d) }
            : {
                ...target,
                action: "update",
                patch: { rect: resizedImageRect(d) },
              },
        );
      }
      return;
    }
    if (d.kind === "select") {
      if (dragged)
        void edit({
          action: "move",
          page: d.page,
          ids: d.ids!,
          offset: { x: end.x - start.x, y: end.y - start.y },
        });
      return;
    }
    if (d.kind === "erase") {
      void edit({
        action: "erase",
        page: d.page,
        id: d.annotation!.id,
        center: end,
        radius: cur.radius,
      });
      return;
    }
    if (d.kind === "Ink" && d.points.length < 2) return;
    if (d.kind === "FreeText") {
      closeContext();
      showFreeText({ page: d.page, point: start, contents: "", error: "" });
      return;
    }
    const info = cur.layout.pages[d.page];
    // Text placement uses display-space extents, then returns to canonical PDF space.
    const display = transform(start, info.pdfToPage);
    const w = 24,
      h = 24;
    const corners =
      d.kind === "Ink"
        ? d.points
        : [
            start,
            transform(
              { x: display.x + w, y: display.y + h },
              inverse(info.pdfToPage),
            ),
          ];
    const rect: PdfRect = [
      Math.min(...corners.map((p) => p.x)),
      Math.min(...corners.map((p) => p.y)),
      Math.max(...corners.map((p) => p.x)),
      Math.max(...corners.map((p) => p.y)),
    ];
    if (rect[2] === rect[0]) rect[2] += 0.01;
    if (rect[3] === rect[1]) rect[3] += 0.01;
    const pendingId = d.kind === "Ink" ? ++nextPendingInk.current : null;
    const token = epoch.current;
    if (pendingId !== null)
      setPendingInk((items) => [
        ...items,
        {
          id: pendingId,
          draft: d,
          color: cur.color,
          width: cur.width,
          revision: null,
        },
      ]);
    void edit({
      action: "create",
      page: d.page,
      kind: d.kind as AnnotationKind,
      rect,
      ink: d.kind === "Ink" ? [d.points] : undefined,
      contents: d.kind === "Ink" ? "" : cur.text,
      color: cur.color,
      width: cur.width,
      fontSize: cur.fontSize,
    }).then((result) => {
      if (pendingId === null || token !== epoch.current) return;
      const revision = result?.editor?.revision;
      setPendingInk((items) =>
        items.flatMap((item) => {
          if (item.id !== pendingId) return [item];
          if (
            revision === undefined ||
            (displayedRevision.current ?? -1) >= revision
          )
            return [];
          return [{ ...item, revision }];
        }),
      );
    });
  }
  const areaPreview = draft && pendingArea(draft);
  const selectedArea =
    selection.length === 1
      ? items.find((a) => a.id === selection[0] && a.editable && a.area)
      : undefined;
  const contextHandle =
    selectedArea?.area && contextMenu?.mode === "selection"
      ? areaHandleAt(selectedArea.area, contextMenu.point, layout.view.scale)
      : undefined;
  return {
    areaPreview,
    removeAreaVertex:
      contextHandle?.kind === "vertex" && selectedArea?.area
        ? () => {
            const area = selectedArea.area!;
            changeArea(selectedArea, {
              ...area,
              points: area.points.filter((_, i) => i !== contextHandle.index),
            });
          }
        : undefined,
    pageScale,
    dimensionStyle,
    setDimensionStyle,
    dimensionMode,
    setDimensionMode,
    undoPoint,
    finishPoints,
    referenceMM,
    dimensionPreviews: draft ? pendingDimensions(draft) : [],
    calibrateScale: (value: number) => {
      showDraft(null);
      setNotice("");
      setReferenceMM(value);
    },
    changeScale: (scale: number) => {
      setReferenceMM(null);
      return edit({ action: "set-scale", page: layout.page, scale });
    },
    locatePagePoint,
    editContext,
    canEditContext:
      contextMenu?.mode === "selection" &&
      !busy &&
      !formDirty &&
      selection.length === 1 &&
      items.some(
        (a) =>
          a.id === selection[0] &&
          a.page === contextMenu.page &&
          a.editable &&
          (a.type === "FreeText" || a.type === "Text"),
      ),
    freeTextDraft,
    previewFreeText,
    freeTextDialogStyle: freeTextDraft?.style ?? freeTextStyle,
    setFreeTextDialogStyle,
    freeTextStyle,
    setFreeTextStyle,
    setFreeTextContents,
    confirmFreeText,
    cancelFreeText,
    escape,
    pendingInk,
    displayed,
    contextMenu,
    insertPdf,
    closeContext,
    hasClipboard,
    imageInput,
    imageFile,
    chooseImage,
    pasteImage,
    copySelection,
    canCopySelection:
      selection.length > 0 &&
      (state.canCopy !== false ||
        selection.every((id) => items.some((a) => a.id === id && a.copyable))),
    deleteSelection,
    paste,
    selectAll,
    state,
    tool,
    setTool,
    items,
    selection,
    pendingField,
    changeField,
    selected: selection.length === 1 ? selection[0] : null,
    setSelected: (id: number | null) => setSelection(id === null ? [] : [id]),
    draft,
    busy,
    notice:
      draft?.areaHandle && areaPreview?.error ? areaPreview.error : notice,
    color,
    setColor,
    width,
    setWidth,
    fontSize,
    setFontSize,
    text,
    setText,
    radius,
    setRadius,
    formDirty: formDirty || freeTextDraft !== null,
    setFormDirty,
    unsaved,
    beginDocumentChange,
    endDocumentChange,
    reset,
    edit,
    save,
    saveName,
    print,
    gesture: {
      tool,
      openContext,
      closeContext,
      hover: (p: Point | null) => {
        lastPointer.current = p;
        if (p && draftRef.current?.kind === "dimension") move(p);
        if (
          !p &&
          draftRef.current?.measurePhase &&
          draftRef.current.measurePhase !== "offset"
        )
          showDraft({ ...draftRef.current, cursor: undefined });
      },
      begin,
      move,
      finish,
      cancel: () => {
        if (draftRef.current?.measurePhase) setNotice("");
        showDraft(null);
        setReferenceMM(null);
      },
      navigate: () => {
        if (draftRef.current?.kind !== "dimension") showDraft(null);
      },
      active: () => draftRef.current !== null,
    },
  };
}
export type AnnotationControls = ReturnType<typeof useAnnotations>;
