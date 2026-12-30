import { PdfAccess, PdfChallenge } from "./access";
import { pageInfos } from "./pages";
import { TileRasterizer } from "./raster";
import { findTextMatches, searchBatchSize } from "./search";
import { AnnotationEditor } from "./annotations";
import * as mupdf from "mupdf";
import type { Request, Reply, PageInfo } from "./types";
let doc: mupdf.PDFDocument | undefined;
let pages: PageInfo[] = [];
let editor: AnnotationEditor | undefined;
let rasterizer: TileRasterizer | undefined;
let textRevision = 0;
self.onmessage = ({ data: r }: MessageEvent<Request>) => {
  try {
    if (r.type === "open") {
      rasterizer?.clear();
      rasterizer = undefined;
      textRevision = 0;
      doc?.destroy();
      doc = undefined;
      editor = undefined;
      mupdf.emptyStore();
      const candidate = new mupdf.PDFDocument(r.data);
      try {
        const access = new PdfAccess(candidate, r.password);
        if (candidate.wasRepaired())
          throw new Error(
            "Die PDF ist beschädigt und müsste repariert werden. Bitte eine intakte Datei verwenden.",
          );
        pages = pageInfos(candidate);
        editor = new AnnotationEditor(
          candidate,
          new Uint8Array(r.data),
          access,
        );
        doc = candidate;
        rasterizer = new TileRasterizer(candidate);
      } catch (e) {
        candidate.destroy();
        throw e;
      }
      self.postMessage({
        id: r.id,
        pages,
        editor: editor!.state(),
      } satisfies Reply);
    } else if (r.type === "ocr-image") {
      const info = pages[r.page];
      if (!editor || info?.id !== r.pageId || info.rotation !== r.rotation)
        throw new Error("Die PDF-Seite hat sich geändert.");
      const ocrImage = editor.ocrImage(r.page);
      self.postMessage({ id: r.id, ocrImage } satisfies Reply, {
        transfer: [ocrImage.pixels.buffer],
      });
    } else if (
      r.type === "select-text" ||
      r.type === "search-text" ||
      r.type === "locate-match"
    ) {
      if (!editor?.access.allows("copy"))
        throw new Error(
          r.type === "select-text"
            ? "Diese PDF erlaubt das Kopieren von Text nicht."
            : "Diese PDF erlaubt das Auslesen des Texts für die Suche nicht.",
        );
      const info = pages[r.page];
      if (!rasterizer || info?.id !== r.pageId || info.rotation !== r.rotation)
        self.postMessage({ id: r.id, stale: true } satisfies Reply);
      else if (r.type === "search-text")
        self.postMessage({
          id: r.id,
          ...findTextMatches(
            rasterizer.searchableText(r.page, info),
            r.query,
            r.offset,
            Math.min(r.limit, searchBatchSize),
          ),
        } satisfies Reply);
      else if (r.type === "locate-match")
        self.postMessage({
          id: r.id,
          matchQuads: rasterizer
            .pageText(r.page, info)
            .locateMatch(r.start, r.end),
        } satisfies Reply);
      else
        self.postMessage({
          id: r.id,
          textSelection: rasterizer.pageText(r.page, info).select(r.query),
        } satisfies Reply);
    } else if (r.type === "preview-free-text") {
      if (!rasterizer || !editor || editor.state().revision !== r.revision) {
        self.postMessage({ id: r.id, stale: true } satisfies Reply);
      } else {
        const freeTextFrame = rasterizer.previewFreeText(r);
        self.postMessage({ id: r.id, freeTextFrame } satisfies Reply, {
          transfer: freeTextFrame ? [freeTextFrame.pixels.buffer] : [],
        });
      }
    } else if (r.type === "list") {
      if (!editor) throw new Error("Keine PDF geöffnet.");
      self.postMessage({
        id: r.id,
        annotations: editor.list(r.page),
        pageScale: editor.scale(r.page),
        editor: editor.state(),
      } satisfies Reply);
    } else if (r.type === "copy") {
      if (!editor) throw new Error("Keine PDF geöffnet.");
      const clipboard = editor.copy(r.page, r.ids);
      self.postMessage({ id: r.id, clipboard } satisfies Reply, {
        transfer: [clipboard.buffer],
      });
    } else if (r.type === "edit") {
      if (!editor) throw new Error("Keine PDF geöffnet.");
      rasterizer?.invalidateAnnotations();
      const before = pages.map((p) => `${p.id}:${p.rotation}`);
      let importNotice: string | undefined;
      const selected = editor.apply(r.command, {
        password: r.password,
        confirmed: r.confirmed,
        onNotice: (message) => {
          importNotice = message;
        },
      });
      const structural = [
        "rotate-page",
        "reorder-pages",
        "delete-pages",
        "insert-pdf",
        "undo",
        "redo",
      ].includes(r.command.action);
      const after = structural
        ? Array.from({ length: doc!.countPages() }, (_, i) => {
            const page = doc!.findPage(i);
            return `${page.asIndirect()}:${page.getInheritable("Rotate").asNumber()}`;
          })
        : before;
      const changed =
        before.length !== after.length ||
        after.some((id, i) => id !== before[i]);
      const state = editor.state();
      if (changed || state.textRevision !== textRevision) rasterizer?.clear();
      textRevision = state.textRevision;
      if (changed) pages = pageInfos(doc!);
      self.postMessage({
        ...(changed
          ? {
              pages,
              importNotice,
              focusPage:
                r.command.action === "insert-pdf" ? r.command.at : undefined,
            }
          : {}),
        id: r.id,
        selected,
        editor: state,
      } satisfies Reply);
    } else if (r.type === "export" || r.type === "print-copy") {
      if (!editor) throw new Error("Keine PDF geöffnet.");
      const bytes =
        r.type === "print-copy" ? editor.printCopy() : editor.export();
      self.postMessage(
        { id: r.id, bytes, editor: editor.state() } satisfies Reply,
        { transfer: [bytes.buffer] },
      );
    } else if (r.type === "ack-export") {
      if (!editor) throw new Error("Keine PDF geöffnet.");
      editor.acknowledgeExport(r.revision);
      self.postMessage({ id: r.id, editor: editor.state() } satisfies Reply);
    } else if (
      r.type === "annotation-bounds" ||
      r.type === "render-annotation-patch"
    ) {
      if (!rasterizer || !editor) throw new Error("Keine PDF geöffnet.");
      const rasterRevision = editor.state().revision;
      if (r.revision !== rasterRevision) {
        self.postMessage({
          id: r.id,
          stale: true,
          rasterRevision,
        } satisfies Reply);
      } else if (r.type === "annotation-bounds") {
        if (!Array.isArray(r.pages) || r.pages.length > 32)
          throw new Error("Zu viele PDF-Seiten angefordert.");
        const annotationBounds = [...new Set(r.pages)].map((page) => ({
          page,
          bounds: rasterizer!.annotationBounds(pages[page], page),
        }));
        self.postMessage({
          id: r.id,
          rasterRevision,
          annotationBounds,
        } satisfies Reply);
      } else {
        const result = rasterizer.composite(pages[r.page], r, r.background);
        self.postMessage(
          { id: r.id, ...result, rasterRevision } satisfies Reply,
          { transfer: [result.pixels.buffer] },
        );
      }
    } else if (r.type === "render-tile") {
      if (!rasterizer || !editor) throw new Error("Keine PDF geöffnet.");
      const result = rasterizer.render(pages[r.page], r, { split: r.split });
      self.postMessage(
        {
          id: r.id,
          ...result,
          rasterRevision: editor.state().revision,
        } satisfies Reply,
        {
          transfer: [
            result.pixels.buffer,
            ...(result.overlayPixels ? [result.overlayPixels.buffer] : []),
          ],
        },
      );
    } else {
      if (!doc) throw new Error("Keine PDF geöffnet.");
      const info = pages[r.page];
      // Bound each raster to 4 MP / 4096 px; CSS zoom remains immediate.
      const scale = Math.min(
        r.scale,
        Math.sqrt(4_000_000 / (info.width * info.height)),
        4096 / Math.max(info.width, info.height),
      );
      if (r.split) {
        if (!rasterizer || !editor) throw new Error("Keine PDF geöffnet.");
        const result = rasterizer.render(
          info,
          {
            page: r.page,
            scale,
            x: 0,
            y: 0,
            width: Math.ceil(info.width * scale),
            height: Math.ceil(info.height * scale),
          },
          { split: true, overview: true },
        );
        self.postMessage(
          {
            id: r.id,
            ...result,
            rasterRevision: editor.state().revision,
          } satisfies Reply,
          {
            transfer: [
              result.pixels.buffer,
              ...(result.overlayPixels ? [result.overlayPixels.buffer] : []),
            ],
          },
        );
        return;
      }
      const p = rasterizer!.loadDisplayPage(r.page);
      try {
        const pix = p.toPixmap(
          [
            scale,
            0,
            0,
            scale,
            -info.origin[0] * scale,
            -info.origin[1] * scale,
          ],
          mupdf.ColorSpace.DeviceRGB,
          true,
          true,
        );
        try {
          const pixels = new Uint8ClampedArray(pix.getPixels());
          self.postMessage(
            {
              id: r.id,
              pixels,
              width: pix.getWidth(),
              height: pix.getHeight(),
            } satisfies Reply,
            { transfer: [pixels.buffer] },
          );
        } finally {
          pix.destroy();
        }
      } finally {
        p.destroy();
        mupdf.shrinkStore(50);
      }
    }
  } catch (e) {
    if (e instanceof PdfChallenge) {
      self.postMessage({ id: r.id, challenge: e.kind } satisfies Reply);
      return;
    }
    self.postMessage({
      id: r.id,
      error:
        e instanceof Error ? e.message : "PDF konnte nicht verarbeitet werden.",
    } satisfies Reply);
  }
};

// Top-level WASM initialization is asynchronous: announce handler readiness.
self.postMessage({ id: 0 } satisfies Reply);
