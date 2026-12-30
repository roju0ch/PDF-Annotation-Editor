import type { Dimension, DimensionSettings } from "./dimension";
import type { Area } from "./area";
import type { Point } from "../viewport";
/** Coordinates are unrotated PDF user-space points, not CSS or MuPDF page space. */
export type PdfRect = [number, number, number, number];
/** The OCR raster follows the displayed CropBox. Word boxes use page points
 * from its top left, including the rotation in effect at recognition time. */
export type OcrWord = { text: string; rect: PdfRect };
export type AnnotationKind = "Ink" | "Text" | "FreeText" | "Stamp";
export type Annotation = {
  id: number;
  page: number;
  type: string;
  rect: PdfRect;
  contents: string;
  editable: boolean;
  copyable?: boolean;
  color: string;
  width: number;
  fontSize: number;
  backgroundColor?: string | null;
  autoSize?: boolean;
  /** User-selected minimum height along the text's vertical axis, in page points. */
  preferredHeight?: number;
  dimension?: Dimension;
  area?: Area;
  ink?: Point[][];
};
export type FreeTextDrag = { corner: number; offset: Point };
/** In-memory native PDF snapshot; never written to the system clipboard. */
export type AnnotationClipboard = Uint8Array<ArrayBuffer>;
export type AnnotationPatch = {
  dimension?: Dimension;
  area?: Area;
  contents?: string;
  color?: string;
  width?: number;
  fontSize?: number;
  backgroundColor?: string | null;
  autoSize?: boolean;
  offset?: Point;
  rect?: PdfRect;
};
export type PageCommand =
  | { action: "rotate-page"; page: number; degrees: -90 | 90 }
  | { action: "reorder-pages"; order: number[] }
  | { action: "delete-pages"; indices: number[] }
  | {
      action: "insert-pdf";
      at: number;
      bytes: Uint8Array<ArrayBuffer>;
      name: string;
    };
export type FormWidget = {
  id: number;
  group: number;
  bounds: PdfRect;
  label: string;
  rotation: number;
} & (
  | { kind: "text"; value: string; multiline: boolean; maxLength: number }
  | { kind: "checkbox" | "radiobutton"; value: string; on: string }
  | {
      kind: "combobox" | "listbox";
      value: string;
      options: { label: string; value: string }[];
    }
  | { kind: "unsupported"; reason: string }
);
export type FieldChange = {
  action: "set-field";
  page: number;
  widget: number;
  value: string;
  session?: number;
};
export type AnnotationCommand =
  | FieldChange
  | PageCommand
  | { action: "set-scale"; page: number; scale: number }
  | { action: "create-area"; page: number; area: Area; color: string }
  | {
      action: "create-dimension";
      page: number;
      dimension: Dimension;
      color: string;
    }
  | {
      action: "create-dimension-chain";
      page: number;
      points: Point[];
      placement: Point;
      settings: DimensionSettings;
      color: string;
    }
  | { action: "ocr"; page: number; words: OcrWord[] }
  | {
      action: "create-image";
      page: number;
      rect: PdfRect;
      bytes: Uint8Array<ArrayBuffer>;
      contents: string;
    }
  | {
      action: "create";
      page: number;
      kind: AnnotationKind;
      rect: PdfRect;
      ink?: Point[][];
      contents: string;
      color: string;
      width: number;
      fontSize: number;
      backgroundColor?: string | null;
      autoSize?: boolean;
      /** Placement anchor in unrotated PDF user space. */
      anchor?: Point;
    }
  | {
      action: "paste";
      page: number;
      point: Point;
      clipboard: AnnotationClipboard;
    }
  | { action: "delete-many"; page: number; ids: number[] }
  | { action: "move"; page: number; ids: number[]; offset: Point }
  | { action: "resize-free-text"; page: number; id: number; drag: FreeTextDrag }
  | { action: "update"; page: number; id: number; patch: AnnotationPatch }
  | { action: "delete"; page: number; id: number }
  | { action: "erase"; page: number; id: number; center: Point; radius: number }
  | { action: "undo" }
  | { action: "redo" };
export type EditorState = {
  revision: number;
  textRevision: number;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canPrint: boolean;
  encrypted?: boolean;
  canCopy?: boolean;
  canExport?: boolean;
  localAnnotations?: boolean;
  ocrReadOnly: string | null;
  /** Original document restriction. Personal marks can still live in memory. */
  readOnly: string | null;
  form?: { widgets: Record<number, FormWidget[]>; warning?: string };
  partiallyTagged?: boolean;
  insertReadOnly?: string | null;
  pageReadOnly?: string | null;
};
export const annotationLabels: Record<string, string> = {
  Stamp: "Bild",
  Ink: "Freihand",
  Text: "Notiz",
  FreeText: "Textfeld",
};
