import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  checkSnapshot,
  MAX_CLIPBOARD_BYTES,
} from "../../core/annotations/clipboard";
import type { AnnotationStore } from "./annotationClipboard";
import { base64, CHUNK_BYTES, decodeChunk } from "./ipcChunks";

const failure =
  "Die Annotationskopie ist nicht verfügbar oder wurde inzwischen geändert. Bitte erneut versuchen.";
const prefix = "plugin:pdf-open|";
type Info = { ticket: number; size: number; marked: boolean };

// A lost IPC acknowledgement must never authorize the deletion part of Cut.
async function call<T>(
  action: string,
  args?: Record<string, unknown>,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      invoke<T>(prefix + action, args),
      new Promise<never>((_, reject) => {
        timer = setTimeout(reject, 10000);
      }),
    ]);
  } catch {
    throw new Error(failure);
  } finally {
    clearTimeout(timer);
  }
}

async function info() {
  const value = await call<Info | null>("annotation_copy_info");
  if (value === null) return null;
  if (
    !value ||
    !Number.isSafeInteger(value.ticket) ||
    value.ticket < 1 ||
    !Number.isSafeInteger(value.size) ||
    value.size < 1 ||
    value.size > MAX_CLIPBOARD_BYTES ||
    typeof value.marked !== "boolean"
  )
    throw new Error(failure);
  return value;
}

export function desktopClipboard(available: () => void): AnnotationStore {
  // Notifications contain no bytes. Re-query when opening the menu in case a
  // window opened after the copy, or an event was missed during startup.
  const stop = listen("annotation-copy-available", available).catch(
    () => undefined,
  );
  return {
    refresh() {
      void info()
        .then((value) => {
          if (value) available();
        })
        .catch(() => {});
    },
    async copy(load, marked) {
      const ticket = await call<number>("begin_annotation_copy", { marked });
      if (!Number.isSafeInteger(ticket) || ticket < 1) throw new Error(failure);
      try {
        const bytes = await load();
        checkSnapshot(bytes);
        for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
          const chunk = bytes.subarray(offset, offset + CHUNK_BYTES);
          const received = await call<number>("append_annotation_copy", {
            ticket,
            offset,
            size: bytes.length,
            base64: base64(chunk),
          });
          if (received !== offset + chunk.length) throw new Error(failure);
        }
        available();
      } catch (error) {
        void call("abort_annotation_copy", { ticket }).catch(() => {});
        throw error;
      }
    },
    async read(image) {
      const current = await info();
      if (!current || (image && current.marked)) return null;
      const bytes = new Uint8Array(current.size);
      for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
        const chunk = await call<Record<string, unknown>>(
          "read_annotation_copy",
          {
            ticket: current.ticket,
            offset,
          },
        );
        decodeChunk(bytes, offset, chunk, failure);
      }
      checkSnapshot(bytes);
      return bytes;
    },
    close() {
      void stop.then((unlisten) => unlisten?.());
    },
  };
}
