import { PdfAccess, PdfChallenge } from "./access";
import { printRaster } from "./print";
import { formWidgets, setField } from "./forms";
import { readArea, writeArea } from "./area";
import {
  dimensionChain,
  rotateAxis,
  shift,
  userUnit,
  type Dimension,
} from "../../core/annotations/dimension";
import {
  pageScale,
  readDimension,
  setPageScale,
  writeDimension,
} from "./dimension";
import {
  checkSnapshot,
  MAX_CLIPBOARD_BYTES,
} from "../../core/annotations/clipboard";
import { freeTextFontKey, resolveFreeTextFont } from "./freeTextFonts";
import {
  pageEditingRestrictions,
  pageInfos,
  pageLabels,
  setLabels,
  prepareImport,
  reorderPages,
  planPageReferences,
} from "./pages";
import { imageInfo } from "../../core/annotations/image";
import { addOcrLayer, ocrRestriction, renderScan } from "./ocr";
import * as mupdf from "mupdf";
import { inverse, transform, type Point } from "../../core/viewport";
import { eraseInk } from "../../core/annotations/erase";
import {
  isAutoFreeText,
  markAutoFreeText,
  preferredTextHeight,
  updateFixedFreeText,
  resizeFreeText,
  sizeFreeText,
  updateAutoFreeText,
} from "./freeText";
import type {
  Annotation,
  AnnotationCommand,
  AnnotationClipboard,
  AnnotationKind,
  EditorState,
  PdfRect,
  PageCommand,
} from "../../core/annotations/model";
const supported = (s: string): s is AnnotationKind =>
  ["Ink", "Text", "FreeText", "Stamp"].includes(s);
function setContents(a: mupdf.PDFAnnotation, contents: string) {
  a.setContents(contents);
  // The WASM string bridge terminates at NUL and cannot carry lone surrogates.
  if (a.getContents() !== contents)
    throw new Error(
      "Der Text enthält ein ungültiges Unicode-Zeichen oder ein Nullzeichen und kann nicht verlustfrei gespeichert werden.",
    );
}
const finite = (n: number, min: number, max: number) => {
  if (!Number.isFinite(n) || n < min || n > max)
    throw new Error("Wert außerhalb des zulässigen Bereichs.");
  return n;
};
const rgb = (s: string): mupdf.Color => {
  if (!/^#[0-9a-f]{6}$/i.test(s)) throw new Error("Ungültige Farbe.");
  return [1, 3, 5].map(
    (i) => parseInt(s.slice(i, i + 2), 16) / 255,
  ) as mupdf.Color;
};
function hex(c: mupdf.AnnotColor) {
  const v =
    c.length === 1
      ? [c[0], c[0], c[0]]
      : c.length === 4
        ? [
            1 - Math.min(1, c[0] + c[3]),
            1 - Math.min(1, c[1] + c[3]),
            1 - Math.min(1, c[2] + c[3]),
          ]
        : c.length === 3
          ? c
          : [0, 0, 0];
  return (
    "#" +
    v
      .map((x) =>
        Math.round(x * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
function checkPoint(p: Point) {
  finite(p.x, -100000, 100000);
  finite(p.y, -100000, 100000);
}
function checkRect(r: PdfRect) {
  r.forEach((v) => finite(v, -100000, 100000));
  if (r[2] <= r[0] || r[3] <= r[1])
    throw new Error("Ungültige Annotationsgröße.");
}
function protectedReason(doc: mupdf.PDFDocument): string | null {
  const trailer = doc.getTrailer();
  const root = trailer.get("Root");
  if (!root.get("Perms").isNull())
    return "Diese PDF enthält Signatur- oder Zertifizierungsrechte.";
  const seen = new Set<number>();
  let count = 0;
  const signature = (fields: mupdf.PDFObject, depth = 0): boolean => {
    if (depth > 32 || ++count > 10000) return true;
    for (let i = 0; i < fields.length; i++) {
      const field = fields.get(i);
      const id = field.asIndirect();
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      if (
        field.get("FT").asName() === "Sig" ||
        signature(field.get("Kids"), depth + 1)
      )
        return true;
    }
    return false;
  };
  return signature(root.get("AcroForm", "Fields"))
    ? "Diese PDF enthält ein Signaturfeld."
    : null;
}
// MuPDF regenerates a Stamp appearance on update, resetting its Matrix. Reapply
// the existing custom appearance to retain image orientation/alpha on later edits.
function updateAnnotation(
  a: mupdf.PDFAnnotation,
  doc: mupdf.PDFDocument,
  page: mupdf.PDFPage,
  reflow = false,
) {
  resolveFreeTextFont(doc, a, page);
  if (isAutoFreeText(a)) {
    if (reflow && preferredTextHeight(a) === undefined) {
      const rect = a.getRect();
      a.getObject().put(
        "Rotate",
        page.getObject().getInheritable("Rotate").asNumber(),
      );
      sizeFreeText(doc, a, page, [rect[0], rect[1]]);
    } else updateAutoFreeText(doc, a, page, reflow);
    return;
  }
  if (a.getType() === "FreeText") {
    updateFixedFreeText(doc, a, page);
    return;
  }
  if (a.getType() === "Stamp") {
    const ap = a.getObject().get("AP", "N");
    if (!ap.isStream()) throw new Error("Bilddarstellung fehlt.");
    const bbox = [0, 1, 2, 3].map((i) =>
      ap.get("BBox", i).asNumber(),
    ) as mupdf.Rect;
    const matrix = ap.get("Matrix").isNull()
      ? mupdf.Matrix.identity
      : ([0, 1, 2, 3, 4, 5].map((i) =>
          ap.get("Matrix", i).asNumber(),
        ) as mupdf.Matrix);
    const data = ap.readStream();
    try {
      a.setAppearance(null, null, matrix, bbox, ap.get("Resources"), data);
    } finally {
      data.destroy();
    }
  }
  a.update();
}
// Never import identities, page trees, relationships or active actions.
const excludedKeys = ["P", "Popup", "IRT", "Parent", "NM", "A", "AA"];

function openSnapshot(bytes: AnnotationClipboard) {
  checkSnapshot(bytes);
  const source = new mupdf.PDFDocument(bytes);
  try {
    const root = source.getTrailer().get("Root");
    if (
      source.needsPassword() ||
      source.wasRepaired() ||
      source.countPages() !== 1 ||
      root.get("AnnotationClipboard").asName() !== "PAE1"
    )
      throw new Error("Ungültige Annotationskopie.");
    const [{ pdfToPage: matrix, rotation: pageRotation }] = pageInfos(source);
    const objects = source.findPage(0).get("Annots");
    if (
      !objects.isArray() ||
      !objects.length ||
      objects.length !== root.get("AnnotationCount").asNumber() ||
      !matrix.every(Number.isFinite) ||
      pageRotation % 90 !== 0
    )
      throw new Error("Unvollständige Zwischenablage.");

    // Use the very same editability checks as for a newly opened PDF. Neither
    // a remote 'editable' bit nor a second set of geometry is authoritative.
    const items = new AnnotationEditor(source, bytes).list(0);
    if (
      items.length !== objects.length ||
      new Set(items.map((a) => a.id)).size !== items.length
    )
      throw new Error("Ungültige Annotationsgruppe.");
    for (const [i, item] of items.entries()) {
      const object = objects.get(i);
      if (
        !item.editable ||
        object.asIndirect() !== item.id ||
        object.get("Subtype").asName() !== item.type ||
        excludedKeys.some((key) => !object.get(key).isNull())
      )
        throw new Error("Nicht unterstützter Zwischenablageinhalt.");
      checkRect(item.rect);
      if (item.type === "Ink") {
        if (!item.ink?.length || item.ink.some((path) => !path.length))
          throw new Error("Ungültiger Freihandpfad.");
        for (const path of item.ink) path.forEach(checkPoint);
      }
    }
    return { source, objects, items, matrix, pageRotation };
  } catch (error) {
    source.destroy();
    throw error;
  }
}
type RecordedOperation = {
  command: AnnotationCommand;
  createdIds: number[];
};
type MultipleIds = {
  action: "paste" | "insert-pdf" | "create-dimension-chain";
};
type ImportOptions = {
  password?: string;
  confirmed?: boolean;
  onNotice?: (message: string) => void;
};
// Drop source credentials with their last live undo operation. The command,
// page state and PDF data contain no added credentials.
const importPasswords = new WeakMap<RecordedOperation, string>();
export class AnnotationEditor {
  private readonly own = new Set<number>();
  // Never grant an imported or pre-existing object ownership through a stale
  // reference when the user undoes a creation and branches the native journal.
  private refreshOwn() {
    this.own.clear();
    const position = this.doc.getJournal().position;
    for (const op of this.operations.slice(0, position)) {
      if (op.command.action !== "insert-pdf")
        for (const id of op.createdIds) this.own.add(id);
    }
  }
  private pageRestriction() {
    return (
      this.readOnly ??
      (this.access.allows("assemble") || this.access.allows("edit")
        ? null
        : "Diese PDF erlaubt keine Seitenbearbeitung.")
    );
  }
  private canExport(position: number) {
    if (this.readOnly) return false;
    if (this.access.allows("annotate")) return true;
    // A form-only or assembly-only grant is independent of commenting. Do not
    // quietly omit local marks, or write them with an unrelated permission.
    const active = this.operations.slice(0, position);
    return (
      (active.length > 0 ||
        this.access.allows("form") ||
        this.access.allows("assemble") ||
        this.access.allows("edit")) &&
      active.every(({ command }) =>
        [
          "insert-pdf",
          "rotate-page",
          "delete-pages",
          "reorder-pages",
          "ocr",
          "set-field",
        ].includes(command.action),
      )
    );
  }
  readonly readOnly: string | null;
  private form: EditorState["form"];
  private formRestriction() {
    return (
      this.readOnly ??
      (this.access.allows("form") || this.access.allows("annotate")
        ? null
        : "Diese PDF erlaubt das Ausfüllen nicht.")
    );
  }
  private refreshForm() {
    try {
      this.form = formWidgets(this.doc, this.formRestriction());
    } catch {
      this.form = {
        widgets: {},
        warning:
          "Formularfelder konnten nicht sicher gelesen werden. Nur Anzeige.",
      };
    }
  }
  private sequence = 0;
  private history = [0];
  private saved = 0;
  private operations: RecordedOperation[] = [];
  constructor(
    private doc: mupdf.PDFDocument,
    private original: Uint8Array<ArrayBuffer>,
    readonly access = new PdfAccess(doc),
  ) {
    this.readOnly = protectedReason(doc);
    doc.disableJS();
    doc.enableJournal();
    this.refreshForm();
  }
  state(): EditorState {
    const j = this.doc.getJournal();
    // An annotation edit leaves page text intact. Undo, redo and branching
    // select the last active OCR command from the same journal as export.
    const lastOcr = j.position
      ? j.steps.lastIndexOf("ocr", j.position - 1)
      : -1;
    return {
      revision: this.history[j.position] ?? 0,
      textRevision: this.history[lastOcr + 1] ?? 0,
      dirty: (this.history[j.position] ?? 0) !== this.saved,
      canUndo: this.doc.canUndo(),
      canRedo: this.doc.canRedo(),
      form: this.form,
      encrypted: this.access.encrypted,
      canCopy: this.access.allows("copy"),
      canExport: this.canExport(j.position),
      localAnnotations: !!this.readOnly || !this.access.allows("annotate"),
      canPrint: this.access.allows("print"),
      ocrReadOnly: ocrRestriction(this.access, this.readOnly),
      readOnly: this.readOnly,
      ...pageEditingRestrictions(this.doc, this.pageRestriction()),
    };
  }
  ocrImage(index: number) {
    const reason = ocrRestriction(this.access, this.readOnly);
    if (reason) throw new Error(reason);
    const page = this.doc.loadPage(index);
    try {
      return renderScan(page);
    } finally {
      page.destroy();
    }
  }
  scale(index: number) {
    return pageScale(this.doc.findPage(index));
  }
  list(index: number): Annotation[] {
    const p = this.doc.loadPage(index);
    try {
      const matrix = p.getTransform(),
        inv = inverse(matrix);
      return p.getAnnotations().map((a) => {
        const type = a.getType(),
          flags = a.getFlags();
        const dimension =
          type === "Line" ? readDimension(a, userUnit(matrix)) : undefined;
        const area =
          type === "Polygon" ? readArea(a, userUnit(matrix)) : undefined;
        const rect = mupdf.Rect.transform(
          supported(type) && a.getObject().isIndirect() && type !== "Ink"
            ? a.getRect()
            : a.getBounds(),
          inv,
        );
        const editable =
          ((!this.readOnly && this.access.allows("annotate")) ||
            this.own.has(a.getObject().asIndirect())) &&
          (supported(type) || !!dimension || !!area) &&
          (type !== "Stamp" ||
            (a.getObject().get("IT").asName() === "StampImage" &&
              a.getObject().get("AP", "N").isStream())) &&
          a.getObject().isIndirect() &&
          !(
            type === "FreeText" &&
            (!a.getObject().get("RC").isNull() ||
              a.getIntent() === "FreeTextCallout")
          ) &&
          !(
            flags &
            (mupdf.PDFAnnotation.IS_READ_ONLY |
              mupdf.PDFAnnotation.IS_LOCKED |
              mupdf.PDFAnnotation.IS_LOCKED_CONTENTS |
              mupdf.PDFAnnotation.IS_HIDDEN |
              mupdf.PDFAnnotation.IS_INVISIBLE |
              mupdf.PDFAnnotation.IS_NO_VIEW)
          );
        return {
          id: a.getObject().asIndirect(),
          page: index,
          type,
          rect,
          contents: a.getContents(),
          editable,
          copyable:
            editable &&
            (this.access.allows("copy") ||
              this.own.has(a.getObject().asIndirect())),
          color: hex(
            type === "FreeText" ? a.getDefaultAppearance().color : a.getColor(),
          ),
          dimension,
          area,
          width: type === "Ink" || dimension || area ? a.getBorderWidth() : 0,
          fontSize: type === "FreeText" ? a.getDefaultAppearance().size : 14,
          ...(type === "FreeText"
            ? {
                backgroundColor: a.getColor().length ? hex(a.getColor()) : null,
                autoSize: isAutoFreeText(a),
                preferredHeight: preferredTextHeight(a),
              }
            : {}),
          ink:
            type === "Ink"
              ? a
                  .getInkList()
                  .map((path) => path.map(([x, y]) => transform({ x, y }, inv)))
              : undefined,
        };
      });
    } finally {
      p.destroy();
    }
  }
  copy(index: number, ids: number[]): AnnotationClipboard {
    if (!ids.length || new Set(ids).size !== ids.length)
      throw new Error("Ungültige Auswahl.");
    if (!this.access.allows("copy") && ids.some((id) => !this.own.has(id)))
      throw new Error("Diese PDF erlaubt das Kopieren nicht.");
    const items = this.list(index);
    const selected = ids.map((id) => {
      const item = items.find((a) => a.id === id);
      if (!item?.editable)
        throw new Error("Diese Annotation kann nicht kopiert werden.");
      return item;
    });
    const page = this.doc.loadPage(index);
    const snapshot = new mupdf.PDFDocument();
    const graft = snapshot.newGraftMap();
    try {
      const objects = snapshot.newArray();
      const native = new Map(
        page.getAnnotations().map((a) => [a.getObject().asIndirect(), a]),
      );
      for (const item of selected) {
        const clean = this.doc.newDictionary();
        // Do not carry page trees, popup/reply relationships or annotation identities.
        native
          .get(item.id)!
          .getObject()
          .forEach((value, key) => {
            if (!excludedKeys.includes(String(key))) clean.put(key, value);
          });
        objects.push(snapshot.addObject(graft.graftObject(clean)));
      }
      // Only the source coordinate system belongs on the empty carrier page.
      // Never graft page contents, unrelated annotations or page resources.
      const carrier = snapshot.addPage([0, 0, 612, 792], 0, {}, "");
      for (const key of ["MediaBox", "CropBox", "Rotate", "UserUnit"]) {
        const value = page.getObject().getInheritable(key);
        if (!value.isNull()) carrier.put(key, graft.graftObject(value));
      }
      carrier.put("Annots", objects);
      snapshot.insertPage(-1, carrier);
      const root = snapshot.getTrailer().get("Root");
      root.put("AnnotationClipboard", snapshot.newName("PAE1"));
      root.put("AnnotationCount", selected.length);
      const buffer = snapshot.saveToBuffer("compress=yes");
      try {
        if (buffer.length > MAX_CLIPBOARD_BYTES)
          throw new Error(
            "Die Auswahl überschreitet die Zwischenablagegrenze von 20 MB.",
          );
        const bytes = new Uint8Array(buffer.asUint8Array());
        // Verify the serialized result before it can replace a valid copy or
        // allow the caller to delete the originals during Cut.
        openSnapshot(bytes).source.destroy();
        return bytes;
      } finally {
        buffer.destroy();
      }
    } finally {
      graft.destroy();
      snapshot.destroy();
      page.destroy();
    }
  }
  apply(c: Extract<AnnotationCommand, MultipleIds>): number[];
  apply(c: Exclude<AnnotationCommand, MultipleIds>): number | null;
  apply(
    c: AnnotationCommand,
    options?: ImportOptions,
  ): number | number[] | null;
  apply(
    c: AnnotationCommand,
    options?: ImportOptions,
  ): number | number[] | null {
    if (c.action === "undo" || c.action === "redo") {
      if (c.action === "undo" && this.doc.canUndo()) this.doc.undo();
      if (c.action === "redo" && this.doc.canRedo()) this.doc.redo();
      this.refreshOwn();
      if (this.form) this.refreshForm();
      return null;
    }
    if (
      c.action === "reorder-pages" ||
      c.action === "delete-pages" ||
      c.action === "insert-pdf" ||
      c.action === "rotate-page"
    )
      return this.editPages(c, options);
    const p = this.doc.loadPage(c.page);
    let id: number | number[] | null;
    try {
      const matrix = p.getTransform();
      const toPage = (pt: Point): mupdf.Point => {
        checkPoint(pt);
        const v = transform(pt, matrix);
        return [v.x, v.y];
      };
      const move = (
        a: mupdf.PDFAnnotation,
        item: Annotation,
        offset: Point,
        reflow = false,
      ) => {
        checkPoint(offset);
        const { x, y } = offset;
        if (item.area) {
          return writeArea(this.doc, p, a, {
            ...item.area,
            offset: shift(item.area.offset ?? { x: 0, y: 0 }, offset),
          });
        }
        if (item.dimension) {
          const d = item.dimension;
          return writeDimension(this.doc, p, a, {
            ...d,
            start: shift(d.start, offset),
            end: shift(d.end, offset),
          });
        }
        if (item.type === "Ink")
          a.setInkList(
            item.ink!.map((path) =>
              path.map((pt) => toPage({ x: pt.x + x, y: pt.y + y })),
            ),
          );
        else {
          const rect = item.rect.map(
            (v, i) => v + (i % 2 === 0 ? x : y),
          ) as PdfRect;
          checkRect(rect);
          a.setRect(mupdf.Rect.transform(rect, matrix));
        }
        updateAnnotation(a, this.doc, p, reflow);
      };
      const beforePosition = this.doc.getJournal().position;
      const hadRedo = this.doc.canRedo();
      const last = this.operations[beforePosition - 1]?.command;
      // Keep consecutive keystrokes in one undo step, but never modify a
      // saved revision or a redo branch. Replay stores just the final value.
      const continued =
        c.action === "set-field" &&
        c.session !== undefined &&
        !hadRedo &&
        this.history[beforePosition] !== this.saved &&
        last?.action === "set-field" &&
        last.widget === c.widget &&
        last.session === c.session;
      if (continued) this.doc.beginImplicitOperation();
      else this.doc.beginOperation(c.action);
      try {
        if (c.action === "set-field") {
          setField(this.doc, p, c, this.formRestriction());
          id = null;
        } else if (c.action === "set-scale") {
          setPageScale(this.doc, p.getObject(), c.scale);
          id = null;
        } else if (c.action === "create-area") {
          const a = p.createAnnotation("Polygon");
          a.setFlags(mupdf.PDFAnnotation.IS_PRINT);
          a.setColor(rgb(c.color));
          writeArea(this.doc, p, a, c.area);
          id = a.getObject().asIndirect();
        } else if (
          c.action === "create-dimension" ||
          c.action === "create-dimension-chain"
        ) {
          const color = rgb(c.color);
          const create = (dimension: Dimension) => {
            const a = p.createAnnotation("Line");
            a.setFlags(mupdf.PDFAnnotation.IS_PRINT);
            a.setColor(color);
            writeDimension(this.doc, p, a, dimension);
            return a.getObject().asIndirect();
          };
          if (c.action === "create-dimension") id = create(c.dimension);
          else {
            const dimensions = dimensionChain(
              c.points,
              c.settings,
              c.placement,
            );
            if (!dimensions.length)
              throw new Error(
                "Mindestens zwei verschiedene Positionen auf der Messachse setzen.",
              );
            id = dimensions.map(create);
          }
        } else if (c.action === "ocr") {
          const reason = ocrRestriction(this.access, this.readOnly);
          if (reason) throw new Error(reason);
          addOcrLayer(this.doc, p, c.words);
          id = null;
        } else if (c.action === "create-image") {
          const size = imageInfo(c.bytes);
          checkRect(c.rect);
          if (c.contents.length > 10000) throw new Error("Text ist zu lang.");
          const image = new mupdf.Image(c.bytes);
          try {
            if (
              image.getWidth() !== size.width ||
              image.getHeight() !== size.height
            )
              throw new Error("Ungültige Bildabmessungen.");
            const a = p.createAnnotation("Stamp");
            id = a.getObject().asIndirect();
            a.setRect(mupdf.Rect.transform(c.rect, matrix));
            setContents(a, c.contents);
            a.setFlags(mupdf.PDFAnnotation.IS_PRINT);
            // MuPDF.js 1.28.6 declares StampImage but its intent setter writes null.
            a.getObject().put("IT", this.doc.newName("StampImage"));
            a.getObject().put("Name", this.doc.newName("Image"));
            a.setColor([]);
            // Custom appearance retains image alpha and compensates page rotation.
            a.setAppearance(
              null,
              null,
              mupdf.Matrix.rotate(
                p.getObject().getInheritable("Rotate").asNumber(),
              ),
              [0, 0, 1, 1],
              { XObject: { I: this.doc.addImage(image) } },
              "/I Do",
            );
            updateAnnotation(a, this.doc, p);
          } finally {
            image.destroy();
          }
        } else if (c.action === "create") {
          if (!supported(c.kind) || c.kind === "Stamp")
            throw new Error("Nicht unterstützter Annotationstyp.");
          checkRect(c.rect);
          if (c.contents.length > 10000) throw new Error("Text ist zu lang.");
          const color = rgb(c.color);
          finite(c.width, 0.1, 30);
          finite(c.fontSize, 6, 96);
          const a = p.createAnnotation(c.kind);
          id = a.getObject().asIndirect();
          setContents(a, c.contents);
          a.setColor(
            c.kind === "FreeText"
              ? c.backgroundColor == null
                ? []
                : rgb(c.backgroundColor)
              : color,
          );
          a.setFlags(mupdf.PDFAnnotation.IS_PRINT);
          if (c.kind === "Ink") {
            if (
              !c.ink?.length ||
              c.ink.length > 1000 ||
              c.ink.reduce((n, s) => n + s.length, 0) > 20000 ||
              c.ink.some((s) => s.length < 2)
            )
              throw new Error("Ungültiger Freihandpfad.");
            a.setInkList(c.ink.map((path) => path.map(toPage)));
            a.setBorderWidth(c.width);
          } else {
            a.setRect(mupdf.Rect.transform(c.rect, matrix));
            if (c.kind === "FreeText") {
              a.getObject().put(
                "Rotate",
                p.getObject().getInheritable("Rotate").asNumber(),
              );
              a.setDefaultAppearance("Helv", c.fontSize, color);
              if (c.autoSize) {
                a.setBorderWidth(0);
                const anchor = c.anchor
                  ? toPage(c.anchor)
                  : (() => {
                      const r = mupdf.Rect.transform(c.rect, matrix);
                      return [r[0], r[1]] as mupdf.Point;
                    })();
                sizeFreeText(this.doc, a, p, anchor);
              }
            }
          }
          if (c.kind !== "FreeText" || !c.autoSize)
            updateAnnotation(a, this.doc, p);
        } else if (c.action === "paste") {
          checkPoint(c.point);
          const clip = openSnapshot(c.clipboard);
          const graft = this.doc.newGraftMap();
          try {
            const rects = clip.items.map((item) =>
              mupdf.Rect.transform(item.rect, clip.matrix),
            );
            const x = Math.min(...rects.map((r) => r[0])),
              y = Math.min(...rects.map((r) => r[1]));
            const anchor = toPage(c.point);
            const shifted = (pt: Point): mupdf.Point => {
              const q = transform(pt, clip.matrix);
              const result: mupdf.Point = [
                q.x - x + anchor[0],
                q.y - y + anchor[1],
              ];
              checkPoint({ x: result[0], y: result[1] });
              return result;
            };
            id = clip.items.map((item, index) => {
              if (
                !item.editable ||
                (!supported(item.type) &&
                  !(item.type === "Polygon" && item.area) &&
                  !(item.type === "Line" && item.dimension))
              )
                throw new Error("Nicht unterstützter Zwischenablageinhalt.");
              const a = p.createAnnotation(item.type);
              const object = a.getObject();
              // Creation installs defaults (e.g. yellow Text icons). Do not add
              // properties that were absent on the source annotation.
              const defaults: (string | number)[] = [];
              object.forEach((_value, key) => {
                if (key !== "P") defaults.push(key);
              });
              defaults.forEach((key) => object.delete(key));
              const copied = graft.graftObject(
                clip.objects.get(index).resolve(),
              );
              copied.forEach((value, key) => object.put(key, value));
              if (item.dimension || item.area) {
                const inv = inverse(matrix);
                const remap = (point: Point) => {
                  const [x, y] = shifted(point);
                  return transform({ x, y }, inv);
                };
                const rotationDelta =
                  p.getObject().getInheritable("Rotate").asNumber() -
                  clip.pageRotation;
                if (item.area) {
                  // Remap the anchor once. As on a normal move, keep placement
                  // separate from the measured vertices to preserve precision.
                  const area = item.area;
                  const unit = userUnit(matrix);
                  const ratio = area.userUnit / unit;
                  const orient = (v: Point) =>
                    rotateAxis(
                      { x: v.x * ratio, y: v.y * ratio },
                      rotationDelta,
                    );
                  const points = area.points.map(orient);
                  const anchor = area.offset
                    ? shift(area.points[0], area.offset)
                    : area.points[0];
                  writeArea(this.doc, p, a, {
                    points,
                    offset: shift(remap(anchor), points[0], -1),
                    ...(area.label && { label: orient(area.label) }),
                    scale: area.scale,
                    userUnit: unit,
                    rotation: area.rotation + rotationDelta,
                  });
                  return object.asIndirect();
                }
                const d = item.dimension!;
                writeDimension(this.doc, p, a, {
                  ...d,
                  start: remap(d.start),
                  end: remap(d.end),
                  userUnit: userUnit(matrix),
                  offset: (d.offset * d.userUnit) / userUnit(matrix),
                  rotation: d.rotation + rotationDelta,
                  ...(d.axis
                    ? { axis: rotateAxis(d.axis, rotationDelta) }
                    : {}),
                });
                return object.asIndirect();
              }
              if (item.type === "Ink") {
                if (!item.ink?.length)
                  throw new Error("Ungültiger Freihandpfad.");
                a.setInkList(item.ink.map((path) => path.map(shifted)));
              } else {
                const r = rects[index];
                a.setRect([
                  r[0] - x + anchor[0],
                  r[1] - y + anchor[1],
                  r[2] - x + anchor[0],
                  r[3] - y + anchor[1],
                ]);
                if (item.type === "FreeText")
                  object.put(
                    "Rotate",
                    (((copied.get("Rotate").asNumber() -
                      clip.pageRotation +
                      p.getObject().getInheritable("Rotate").asNumber()) %
                      360) +
                      360) %
                      360,
                  );
              }
              if (item.type === "Stamp") {
                const rotation =
                  p.getObject().getInheritable("Rotate").asNumber() -
                  clip.pageRotation;
                if (rotation % 360 !== 0) {
                  const sourceAP = object.get("AP", "N");
                  const bbox = [0, 1, 2, 3].map((i) =>
                    sourceAP.get("BBox", i).asNumber(),
                  ) as mupdf.Rect;
                  const sourceMatrix = sourceAP.get("Matrix");
                  const effective = sourceMatrix.isNull()
                    ? bbox
                    : mupdf.Rect.transform(
                        bbox,
                        [0, 1, 2, 3, 4, 5].map((i) =>
                          sourceMatrix.get(i).asNumber(),
                        ) as mupdf.Matrix,
                      );
                  // Detach first: appearances may be shared with other annotations.
                  object.put("AP", this.doc.newDictionary());
                  a.setAppearance(
                    null,
                    null,
                    mupdf.Matrix.rotate(rotation),
                    effective,
                    { XObject: { Source: sourceAP } },
                    "/Source Do",
                  );
                }
              }
              updateAnnotation(a, this.doc, p);
              return object.asIndirect();
            });
          } finally {
            graft.destroy();
            clip.source.destroy();
          }
        } else if (c.action === "delete-many") {
          if (!c.ids.length || new Set(c.ids).size !== c.ids.length)
            throw new Error("Ungültige Auswahl.");
          const items = new Map(
            this.list(c.page).map((item) => [item.id, item]),
          );
          const native = new Map(
            p.getAnnotations().map((a) => [a.getObject().asIndirect(), a]),
          );
          for (const selectedId of c.ids) {
            if (!items.get(selectedId)?.editable || !native.has(selectedId))
              throw new Error(
                "Diese Annotation kann nicht ausgeschnitten werden.",
              );
            p.deleteAnnotation(native.get(selectedId)!);
          }
          id = null;
        } else if (c.action === "move") {
          if (!c.ids.length || new Set(c.ids).size !== c.ids.length)
            throw new Error("Ungültige Gruppenauswahl.");
          checkPoint(c.offset);
          const items = new Map(
            this.list(c.page).map((item) => [item.id, item]),
          );
          const native = new Map(
            p.getAnnotations().map((a) => [a.getObject().asIndirect(), a]),
          );
          for (const selectedId of c.ids) {
            const item = items.get(selectedId);
            const a = native.get(selectedId);
            if (!item?.editable || !a)
              throw new Error(
                "Die Auswahl enthält eine nicht bearbeitbare Annotation.",
              );
            move(a, item, c.offset);
          }
          id = null;
        } else {
          const item = this.list(c.page).find((a) => a.id === c.id);
          if (!item?.editable)
            throw new Error("Diese Annotation kann nicht bearbeitet werden.");
          const a = p
            .getAnnotations()
            .find((a) => a.getObject().asIndirect() === c.id)!;
          id = c.id;
          if (c.action === "delete") {
            p.deleteAnnotation(a);
            id = null;
          } else if (c.action === "resize-free-text") {
            if (
              item.type !== "FreeText" ||
              !Number.isInteger(c.drag.corner) ||
              c.drag.corner < 0 ||
              c.drag.corner > 3
            )
              throw new Error("Ungültiger Textfeldgriff.");
            checkPoint(c.drag.offset);
            resolveFreeTextFont(this.doc, a, p);
            resizeFreeText(this.doc, a, p, c.drag);
          } else if (c.action === "erase") {
            if (item.type !== "Ink")
              throw new Error("Teilradierung ist nur für Freihand verfügbar.");
            checkPoint(c.center);
            finite(c.radius, 0.1, 500);
            const paths = eraseInk(
              item.ink!,
              c.center,
              c.radius + item.width / 2,
            );
            if (paths.length) {
              a.setInkList(paths.map((path) => path.map(toPage)));
              updateAnnotation(a, this.doc, p);
            } else {
              p.deleteAnnotation(a);
              id = null;
            }
          } else {
            resolveFreeTextFont(this.doc, a, p);
            const patch = c.patch;
            let dimension: Dimension | undefined = item.dimension;
            if (patch.dimension) {
              if (
                !dimension ||
                patch.offset ||
                patch.dimension.scale !== dimension.scale ||
                patch.dimension.rotation !== dimension.rotation
              )
                throw new Error("Ungültige Änderung der Bemassung.");
              dimension = patch.dimension;
            }
            if (
              patch.area &&
              (!item.area ||
                patch.offset ||
                patch.area.scale !== item.area.scale ||
                patch.area.rotation !== item.area.rotation)
            )
              throw new Error("Ungültige Änderung der Fläche.");
            const area = patch.area ?? item.area;
            if ((dimension || area) && patch.contents !== undefined)
              throw new Error("Die Masszahl wird automatisch berechnet.");
            if (patch.contents !== undefined) {
              if (patch.contents.length > 10000)
                throw new Error("Text ist zu lang.");
              setContents(a, patch.contents);
            }
            if (patch.rect) {
              if (item.type !== "Stamp")
                throw new Error("Größenänderung ist nur für Bilder verfügbar.");
              checkRect(patch.rect);
              const ratio =
                (item.rect[2] - item.rect[0]) / (item.rect[3] - item.rect[1]);
              const nextRatio =
                (patch.rect[2] - patch.rect[0]) /
                (patch.rect[3] - patch.rect[1]);
              if (Math.abs(nextRatio / ratio - 1) > 0.001)
                throw new Error("Das Seitenverhältnis muss erhalten bleiben.");
              a.setRect(mupdf.Rect.transform(patch.rect, matrix));
            }
            if (patch.color !== undefined) {
              if (item.type === "Stamp")
                throw new Error("Bildfarben können nicht geändert werden.");
              const color = rgb(patch.color);
              if (item.type === "FreeText") {
                const da = a.getDefaultAppearance();
                a.setDefaultAppearance(
                  freeTextFontKey(a) || "Helv",
                  da.size || 14,
                  color,
                );
              } else a.setColor(color);
            }
            if (patch.width !== undefined) {
              if (item.type !== "Ink")
                throw new Error("Strichbreite gilt nur für Freihand.");
              a.setBorderWidth(finite(patch.width, 0.1, 30));
            }
            if (patch.fontSize !== undefined) {
              if (item.type !== "FreeText")
                throw new Error("Schriftgröße gilt nur für Textfelder.");
              const da = a.getDefaultAppearance();
              a.setDefaultAppearance(
                freeTextFontKey(a) || "Helv",
                finite(patch.fontSize, 6, 96),
                da.color,
              );
            }
            if (patch.backgroundColor !== undefined) {
              if (item.type !== "FreeText")
                throw new Error("Hintergrundfarbe gilt nur für Textfelder.");
              a.setColor(
                patch.backgroundColor === null
                  ? []
                  : rgb(patch.backgroundColor),
              );
            }
            if (patch.autoSize !== undefined) {
              if (item.type !== "FreeText")
                throw new Error("Automatische Größe gilt nur für Textfelder.");
              markAutoFreeText(a, patch.autoSize);
            }
            const reflow =
              patch.contents !== undefined ||
              patch.fontSize !== undefined ||
              patch.autoSize === true;
            if (patch.offset) move(a, item, patch.offset, reflow);
            else if (area) writeArea(this.doc, p, a, area);
            else if (dimension) writeDimension(this.doc, p, a, dimension);
            else updateAnnotation(a, this.doc, p, reflow);
          }
        }
        this.doc.endOperation();
        if (c.action === "set-field") this.refreshForm();
        this.record(
          c,
          continued ? beforePosition - 1 : beforePosition,
          Array.isArray(id)
            ? [...id]
            : (c.action === "create" ||
                  c.action === "create-image" ||
                  c.action === "create-area" ||
                  c.action === "create-dimension") &&
                id !== null
              ? [id]
              : [],
        );
      } catch (e) {
        this.doc.abandonOperation();
        if (hadRedo && !this.doc.canRedo()) this.restoreRedo(beforePosition);
        throw e;
      }
      return id;
    } finally {
      p.destroy();
    }
  }
  private record(
    command: AnnotationCommand,
    before: number,
    createdIds: number[],
    password?: string,
  ) {
    const position = this.doc.getJournal().position;
    if (position > before) {
      this.history.splice(position);
      this.history[position] = ++this.sequence;
      this.operations.splice(position - 1);
      this.operations[position - 1] = {
        command: structuredClone(command),
        createdIds,
      };
      if (password)
        importPasswords.set(this.operations[position - 1], password);
      if (command.action !== "insert-pdf")
        for (const id of createdIds) this.own.add(id);
    }
  }
  private editPages(c: PageCommand, options?: ImportOptions): number[] | null {
    const { insertReadOnly, pageReadOnly } = pageEditingRestrictions(
      this.doc,
      this.pageRestriction(),
    );
    const reason = c.action === "insert-pdf" ? insertReadOnly : pageReadOnly;
    if (reason) throw new Error(reason);
    const count = this.doc.countPages();
    let source: mupdf.PDFDocument | undefined;
    let insert: ReturnType<typeof prepareImport> | undefined;
    let targets: ReturnType<typeof planPageReferences> = [];
    const removed = new Set<number>(
      c.action === "delete-pages" ? c.indices : [],
    );
    try {
      if (c.action === "rotate-page") {
        if (
          !Number.isInteger(c.page) ||
          c.page < 0 ||
          c.page >= count ||
          (c.degrees !== -90 && c.degrees !== 90)
        )
          throw new Error("Ungültige Seitendrehung.");
      } else if (c.action === "reorder-pages") {
        if (
          c.order.length !== count ||
          new Set(c.order).size !== count ||
          c.order.some((i) => !Number.isInteger(i) || i < 0 || i >= count)
        )
          throw new Error("Ungültige Seitenreihenfolge.");
        if (c.order.every((v, i) => v === i)) return null;
        planPageReferences(this.doc, removed);
      } else if (c.action === "delete-pages") {
        if (
          !removed.size ||
          removed.size !== c.indices.length ||
          c.indices.some((i) => !Number.isInteger(i) || i < 0 || i >= count)
        )
          throw new Error("Ungültige Seitenauswahl.");
        if (removed.size === count)
          throw new Error("Mindestens eine Seite muss im Dokument verbleiben.");
        targets = planPageReferences(this.doc, removed);
      } else {
        if (!Number.isInteger(c.at) || c.at < 0 || c.at > count)
          throw new Error("Ungültige Einfügeposition.");
        if (
          c.bytes.length < 5 ||
          c.bytes.length > 100 * 1024 * 1024 ||
          !new TextDecoder().decode(c.bytes.slice(0, 1024)).includes("%PDF-")
        )
          throw new Error("Bitte eine gültige PDF bis 100 MB hinzufügen.");
        const retained = this.operations
          .slice(0, this.doc.getJournal().position)
          .reduce(
            (sum, op) =>
              sum +
              (op.command.action === "insert-pdf"
                ? op.command.bytes.length
                : 0),
            this.original.length,
          );
        if (retained + c.bytes.length > 150 * 1024 * 1024)
          throw new Error(
            "Die zusammengestellten Quelldateien überschreiten 150 MB.",
          );
        source = new mupdf.PDFDocument(c.bytes);
        const access = new PdfAccess(source, options?.password);
        if (source.wasRepaired())
          throw new Error("Beschädigte PDFs können nicht hinzugefügt werden.");
        if (!access.allows("copy"))
          throw new Error("Die Beilage erlaubt die Entnahme von Seiten nicht.");
        const protectedSource = protectedReason(source);
        if (protectedSource) throw new Error(protectedSource);
        if (access.encrypted && !options?.confirmed)
          throw new PdfChallenge("protection");
        if (count + source.countPages() > 2000)
          throw new Error("Zusammen sind maximal 2000 Seiten erlaubt.");
        insert = prepareImport(
          this.doc,
          source,
          c.at,
          c.name.slice(0, 255),
          options?.onNotice,
        );
      }
      const before = this.doc.getJournal().position;
      const hadRedo = this.doc.canRedo();
      this.doc.beginOperation(c.action);
      try {
        let ids: number[] | null = null;
        if (c.action === "reorder-pages") {
          const labels = pageLabels(this.doc);
          reorderPages(this.doc, c.order);
          if (labels)
            setLabels(
              this.doc,
              c.order.map((i) => labels[i]),
            );
        } else if (c.action === "delete-pages") {
          const labels = pageLabels(this.doc);
          for (const { array, target } of targets) array.put(0, target);
          for (const i of [...removed].sort((a, b) => b - a))
            this.doc.deletePage(i);
          if (labels)
            setLabels(
              this.doc,
              labels.filter((_, i) => !removed.has(i)),
            );
        } else if (c.action === "rotate-page") {
          const page = this.doc.findPage(c.page);
          const rotation = page.getInheritable("Rotate").asNumber();
          // Override inherited rotation on this page only. Native annotations,
          // content streams, CropBox and appearance flags remain untouched.
          page.put("Rotate", (((rotation + c.degrees) % 360) + 360) % 360);
        } else ids = insert!();
        this.doc.endOperation();
        this.record(c, before, ids ? [...ids] : [], options?.password);
        return ids;
      } catch (error) {
        this.doc.abandonOperation();
        if (hadRedo && !this.doc.canRedo()) this.restoreRedo(before);
        throw error;
      }
    } finally {
      source?.destroy();
    }
  }
  private replayOperation(
    operation: RecordedOperation,
    ids: Map<number, number>,
  ) {
    const command = structuredClone(operation.command);
    if (command.action === "set-field") delete command.session;
    if ("id" in command) command.id = ids.get(command.id) ?? command.id;
    if (command.action === "move" || command.action === "delete-many")
      command.ids = command.ids.map((id) => ids.get(id) ?? id);
    const id = this.apply(command, {
      password: importPasswords.get(operation),
      confirmed: true,
    });
    const created = Array.isArray(id) ? id : id === null ? [] : [id];
    operation.createdIds.forEach((originalId, index) => {
      if (created[index] === undefined)
        throw new Error("PDF-Objektzuordnung beim Wiederholen fehlgeschlagen.");
      ids.set(originalId, created[index]);
    });
  }
  // MuPDF abandons the writes but discards any native redo tail on the first
  // mutation. Rebuild that tail with the same ID mapping used by export.
  private restoreRedo(position: number) {
    const pending = this.operations.slice(position);
    const revisions = this.history.slice(position + 1);
    const ids = new Map<number, number>();
    try {
      for (const [i, operation] of pending.entries()) {
        this.replayOperation(operation, ids);
        this.history[position + i + 1] = revisions[i];
      }
    } finally {
      while (this.doc.getJournal().position > position) this.doc.undo();
      this.refreshOwn();
    }
  }
  private sourceForOutput(): Uint8Array<ArrayBuffer> {
    // MuPDF accepts extra bytes before the PDF header. Its cross-reference
    // offsets start at that header, as must the copy handed to a print service.
    const header = new TextDecoder("latin1")
      .decode(this.original.subarray(0, 1024))
      .indexOf("%PDF-");
    return header > 0 ? this.original.subarray(header) : this.original;
  }
  printCopy(): Uint8Array<ArrayBuffer> {
    if (!this.access.allows("print"))
      throw new Error("Diese PDF erlaubt das Drucken nicht.");
    if (this.access.encrypted || this.readOnly)
      return printRaster(this.doc, this.access.allows("print-hq"), this.own);
    // A confirmed save can be clean with edits still in the journal. Only
    // position zero is the original.
    return this.doc.getJournal().position === 0
      ? this.sourceForOutput().slice()
      : this.export();
  }
  export(): Uint8Array<ArrayBuffer> {
    if (this.readOnly) throw new Error(this.readOnly);
    if (!this.canExport(this.doc.getJournal().position))
      throw new Error(
        "Diese PDF erlaubt das Einbetten der eigenen Annotationen nicht.",
      );
    // Incremental updates retain original streams and unsupported PDF objects.
    if (!this.doc.canBeSavedIncrementally())
      throw new Error(
        "Diese Datei kann nicht sicher inkrementell gespeichert werden.",
      );
    // MuPDF incremental buffer writes change native startxref state. Replaying the
    // active commands on original bytes isolates export from the live undo journal.
    const source = this.sourceForOutput();
    const output = new mupdf.PDFDocument(source);
    let buffer: mupdf.Buffer | undefined;
    try {
      const replay = new AnnotationEditor(
        output,
        source,
        this.access.reopen(output),
      );
      const ids = new Map<number, number>();
      const active = this.operations.slice(0, this.doc.getJournal().position);
      for (const operation of active) {
        // Page calibration is a session preference without content edit rights.
        if (
          operation.command.action === "set-scale" &&
          !this.access.allows("edit")
        )
          continue;
        replay.replayOperation(operation, ids);
      }
      // A deletion must also discard superseded revisions and unreachable page
      // objects from the exported file. Keep the normal incremental path otherwise.
      const deleted = active.some(
        ({ command }) => command.action === "delete-pages",
      );
      buffer = output.saveToBuffer(
        (deleted ? "garbage=1" : "incremental=yes") +
          ",compress=yes,encrypt=keep",
      );
      const bytes = new Uint8Array(buffer.asUint8Array());
      if (bytes.length > 150 * 1024 * 1024)
        throw new Error("Die exportierte PDF überschreitet 150 MB.");
      const check = new mupdf.PDFDocument(bytes);
      try {
        this.access.reopen(check);
        if (check.wasRepaired() || check.countPages() !== this.doc.countPages())
          throw new Error(
            "Die exportierte PDF hat die Prüfung nicht bestanden.",
          );
      } finally {
        check.destroy();
      }
      return bytes;
    } finally {
      buffer?.destroy();
      output.destroy();
    }
  }
  acknowledgeExport(revision: number) {
    if (this.state().revision === revision) this.saved = revision;
  }
}
