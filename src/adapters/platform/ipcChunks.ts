export const CHUNK_BYTES = 256 * 1024;

export function base64(bytes: Uint8Array<ArrayBuffer>) {
  let binary = "";
  // Spreading a whole 256-KiB chunk exceeds some WebViews' argument limit.
  for (let offset = 0; offset < bytes.length; offset += 8192)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}

export function decodeChunk(
  bytes: Uint8Array,
  offset: number,
  chunk: Record<string, unknown> | null,
  message: string,
) {
  if (
    chunk?.offset !== offset ||
    typeof chunk.base64 !== "string" ||
    !chunk.base64.length ||
    chunk.base64.length > 4 * Math.ceil(CHUNK_BYTES / 3) ||
    chunk.base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(chunk.base64)
  )
    throw new Error(message);
  const decoded = atob(chunk.base64);
  if (
    decoded.length !== Math.min(CHUNK_BYTES, bytes.length - offset) ||
    btoa(decoded) !== chunk.base64
  )
    throw new Error(message);
  for (let i = 0; i < decoded.length; i++)
    bytes[offset + i] = decoded.charCodeAt(i);
}
