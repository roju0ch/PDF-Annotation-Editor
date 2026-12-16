import type { AnnotationClipboard } from "./model";

export const MAX_CLIPBOARD_BYTES = 20 * 1024 * 1024;

// The transport accepts only our bounded, versioned MuPDF snapshot. The PDF
// worker also checks the actual catalog, page and every object before import.
export function checkSnapshot(
  bytes: unknown,
): asserts bytes is AnnotationClipboard {
  const invalid = "Ungültige Annotationskopie. Bitte erneut kopieren.";
  if (
    !(bytes instanceof Uint8Array) ||
    !(bytes.buffer instanceof ArrayBuffer) ||
    bytes.byteLength !== bytes.buffer.byteLength ||
    bytes.byteLength > MAX_CLIPBOARD_BYTES
  )
    throw new Error(invalid);
  const decoder = new TextDecoder();
  const header = decoder.decode(bytes.subarray(0, 512));
  if (
    !header.startsWith("%PDF-") ||
    !header.includes("/AnnotationClipboard/PAE1/") ||
    decoder.decode(bytes.subarray(-6)) !== "%%EOF\n"
  )
    throw new Error(invalid);
}
