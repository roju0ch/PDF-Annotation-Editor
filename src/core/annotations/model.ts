import type { Matrix, Point } from "../viewport";
/** Coordinates are unrotated PDF user-space points, not CSS or MuPDF page space. */
export type PdfRect = [number, number, number, number];
export type AnnotationKind = "Ink" | "Text" | "FreeText" | "Stamp";
export type Annotation = {
  id: number;
  page: number;
  type: string;
  rect: PdfRect;
  contents: string;
  editable: boolean;
  color: string;
  width: number;
  fontSize: number;
  backgroundColor?: string | null;
  autoSize?: boolean;
  /** User-selected minimum height along the text's vertical axis, in page points. */
  preferredHeight?: number;
  ink?: Point[][];
};
export type FreeTextDrag = { corner: number; offset: Point };
/** In-memory native PDF snapshot; never written to the system clipboard. */
export type AnnotationClipboard = {
  bytes: Uint8Array<ArrayBuffer>;
  items: Annotation[];
  matrix: Matrix;
  pageRotation: number;
};
export type AnnotationPatch = {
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
export type AnnotationCommand =
  | PageCommand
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
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canPrint: boolean;
  readOnly: string | null;
  pageReadOnly?: string | null;
};
export const annotationLabels: Record<string, string> = {
  Stamp: "Bild",
  Ink: "Freihand",
  Text: "Notiz",
  FreeText: "Textfeld",
};
