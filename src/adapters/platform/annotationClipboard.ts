import { isTauri } from "@tauri-apps/api/core";
import { checkSnapshot } from "../../core/annotations/clipboard";
import type { AnnotationClipboard } from "../../core/annotations/model";
import { supportsMultiplePdfWindows } from "./pdfWindows";
import { desktopClipboard } from "./desktopClipboard";

export type AnnotationStore = {
  copy: (
    load: () => Promise<AnnotationClipboard>,
    marked: boolean,
  ) => Promise<void>;
  // If the OS marker was blocked, an old screenshot may still be present.
  // An explicit "Bild aus Zwischenablage" always bypasses this decision.
  read: (image: boolean) => Promise<AnnotationClipboard | null>;
  refresh?: () => void;
  close: () => void;
  hint?: string;
};

function localClipboard(available: () => void, hint?: string): AnnotationStore {
  let current: AnnotationClipboard | null = null;
  let marked = false;
  return {
    hint,
    async copy(load, marker) {
      const bytes = await load();
      checkSnapshot(bytes);
      current = bytes;
      marked = marker;
      available();
    },
    async read(image) {
      return image && marked ? null : current;
    },
    close() {
      current = null;
    },
  };
}

const fallback =
  "Nur in diesem Tab verfügbar. Dieser Browser unterstützt keine gemeinsame Zwischenablage.";

export function connectAnnotationClipboard(
  available: () => void,
): AnnotationStore {
  if (supportsMultiplePdfWindows()) return desktopClipboard(available);
  if (isTauri()) return localClipboard(available);

  let worker: SharedWorker;
  try {
    worker = new SharedWorker(
      new URL("./annotationClipboard.worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
  } catch {
    return localClipboard(available, fallback);
  }

  const port = worker.port;
  const error = () =>
    new Error(
      "Die gemeinsame Zwischenablage ist nicht verfügbar oder wurde inzwischen geändert. Bitte erneut versuchen.",
    );
  // A private reply port prevents a late response from completing a later paste.
  function request(message: object): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const { port1, port2 } = new MessageChannel();
      const timer = setTimeout(() => {
        port1.close();
        reject(error());
      }, 10000);
      port1.onmessage = ({ data }) => {
        port1.close();
        clearTimeout(timer);
        if (data === false) reject(error());
        else resolve(data);
      };
      port.postMessage(message, [port2]);
    });
  }

  // Some browsers expose the constructor but block loading a shared worker.
  const ready = new Promise<boolean>((resolve) => {
    const blocked = () => {
      port.close();
      resolve(false);
    };
    const timer = setTimeout(blocked, 10000);
    worker.onerror = () => {
      clearTimeout(timer);
      blocked();
    };
    port.onmessage = ({ data }) => {
      clearTimeout(timer);
      worker.onerror = null;
      resolve(true);
      if (data === "available") available();
    };
  });
  const local = localClipboard(available, fallback);
  const store: AnnotationStore = {
    async copy(load, marked) {
      if (!(await ready)) {
        store.hint = fallback;
        return local.copy(load, marked);
      }
      const ticket = await request({ action: "begin" });
      if (!Number.isSafeInteger(ticket)) throw error();
      const bytes = await load();
      checkSnapshot(bytes);
      if ((await request({ action: "write", ticket, bytes, marked })) !== true)
        throw error();
    },
    async read(image) {
      if (!(await ready)) return local.read(image);
      const bytes = await request({ action: "read", image });
      if (bytes !== null) checkSnapshot(bytes);
      return bytes;
    },
    close() {
      local.close();
      port.postMessage("close");
      port.close();
    },
  };
  return store;
}
