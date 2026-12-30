import type { Point as TextPoint, Quad } from "mupdf";
import type {
  Annotation,
  AnnotationCommand,
  AnnotationClipboard,
  EditorState,
  FreeTextDrag,
  PdfRect,
} from "../../core/annotations/model";
import type { RasterBox, TileRequest } from "./raster";
import type { Matrix } from "../../core/viewport";
export type PageInfo = {
  id: number;
  rotation: number;
  width: number;
  height: number;
  origin: [number, number];
  pdfToPage: Matrix;
};
export type TextQuery =
  | { mode: "all" | "probe" }
  | { mode: "word"; at: TextPoint }
  | { mode: "range"; start: TextPoint; end: TextPoint };
export type TextSelection = {
  readable: boolean;
  text: string;
  quads: Quad[];
};
export type OcrImage = {
  pixels: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  scale: number;
};
export type TextMatch = {
  start: number;
  end: number;
  before: string;
  text: string;
  after: string;
};
type TextPageRequest = { page: number; pageId: number; rotation: number };
export type FreeTextPreviewRequest = {
  type: "preview-free-text";
  page: number;
  annotationId: number;
  drag: FreeTextDrag;
  scale: number;
  clip: PdfRect;
  revision: number;
};
export type FreeTextFrame = {
  rect: PdfRect;
  box: PdfRect;
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
};
export type Payload =
  | FreeTextPreviewRequest
  | ({ type: "ocr-image" } & TextPageRequest)
  | ({ type: "select-text"; query: TextQuery } & TextPageRequest)
  | ({
      type: "search-text";
      query: string;
      offset: number;
      limit: number;
    } & TextPageRequest)
  | ({ type: "locate-match"; start: number; end: number } & TextPageRequest)
  | { type: "open"; data: ArrayBuffer; password?: string }
  | { type: "render"; page: number; scale: number; split?: boolean }
  | ({ type: "render-tile"; split?: boolean } & TileRequest)
  | { type: "annotation-bounds"; pages: number[]; revision: number }
  | ({
      type: "render-annotation-patch";
      background: Uint8ClampedArray<ArrayBuffer>;
      revision: number;
    } & TileRequest)
  | { type: "list"; page: number }
  | { type: "copy"; page: number; ids: number[] }
  | {
      type: "edit";
      command: AnnotationCommand;
      password?: string;
      confirmed?: boolean;
    }
  | { type: "export" }
  | { type: "print-copy" }
  | { type: "ack-export"; revision: number };
export type Request = { id: number } & Payload;
export type Reply = {
  ocrImage?: OcrImage;
  freeTextFrame?: FreeTextFrame;
  textSelection?: TextSelection;
  textMatches?: TextMatch[];
  nextOffset?: number;
  matchQuads?: Quad[];
  annotations?: Annotation[];
  pageScale?: number;
  editor?: EditorState;
  selected?: number | number[] | null;
  clipboard?: AnnotationClipboard;
  bytes?: Uint8Array<ArrayBuffer>;
  id: number;
  challenge?: "password" | "protection";
  importNotice?: string;
  error?: string;
  pages?: PageInfo[];
  focusPage?: number;
  pixels?: Uint8ClampedArray<ArrayBuffer>;
  overlayPixels?: Uint8ClampedArray<ArrayBuffer>;
  overlayBox?: RasterBox;
  rasterRevision?: number;
  stale?: boolean;
  annotationBounds?: {
    page: number;
    bounds: [number, number, number, number][];
  }[];
  width?: number;
  height?: number;
};
