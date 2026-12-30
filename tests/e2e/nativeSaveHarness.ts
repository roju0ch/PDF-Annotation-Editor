import { expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import * as mupdf from "mupdf";
import { tool } from "./menus";

export type Outcome = "saved" | "cancelled" | "failure";
export type NativeOpenRequest = {
  id: string;
  fileName: string;
  base64: string;
  error?: { code: string; message: string };
};
type SaveTransaction = {
  sourceId?: string;
  replaceOriginal?: boolean;
  fileName: string;
  expected: number;
  received: number;
  chunks: string[];
};
export type NativeSaveState = {
  calls: string[];
  transactions: SaveTransaction[];
  mode: Outcome | "hold";
  pendingFinish: boolean;
  workerDirty: boolean | null;
  acknowledgements: number;
  browserDownloads: number;
  openQueue: NativeOpenRequest[];
  picked?: NativeOpenRequest;
  openCalls: { command: string; id?: string; offset?: number }[];
  finishedOpens: string[];
  workerOpens: number;
  workerExports: number;
  printCopies: number;
  windowCalls: { command: string; args: Record<string, unknown> }[];
  windowReports: Record<string, unknown>[];
  windowLabel: string;
  createdWindows: number;
  closedWindows: number;
  cancelledCloses: number;
  closeRequests: number;
  closeListenerCount: () => number;
  requestWindowClose: () => Promise<void>;
  enqueueOpen: (request: NativeOpenRequest) => void;
  wakeOpen: () => void;
  failAcknowledgement?: boolean;
  release?: (outcome: Outcome) => void;
};
export type TestWindow = typeof globalThis & {
  nativeSaveTest: NativeSaveState;
  annotationIpc?: (
    command: string,
    args: Record<string, unknown>,
  ) => Promise<unknown>;
};
export const savedName = "fixture-annotiert-gewählt.pdf";
export const comment = "Plattform-Speichertest\nZweite Zeile";
export const errorText = "Kein Schreibzugriff auf das gewählte Dokument.";

/** Only the platform IPC is simulated. Export/edit/ack use the real PDF worker.
 * Native Android ContentResolver and desktop filesystem tests run separately.
 * This bridge does not claim to exercise real operating-system dialogs.
 */
export type NativePlatform = "android" | "ios" | "windows" | "macos" | "linux";
export type NativeWindowOptions = { label: string; savedFileName?: string };
const agents: Record<NativePlatform, string> = {
  android: "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36",
  ios: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
  macos: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
};
export async function nativeSaveBridge(
  page: Page,
  mode: NativeSaveState["mode"],
  platform: NativePlatform = "android",
  initialOpens: NativeOpenRequest[] = [],
  nativeWindow?: NativeWindowOptions,
  expectedPrintPages = 3,
) {
  await page.setViewportSize(
    platform === "android" || platform === "ios"
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
  );
  const namespace =
    platform === "ios"
      ? "ios-bridge"
      : platform === "android"
        ? "android-bridge"
        : "desktop-save";
  const userAgent = agents[platform];
  await page.addInitScript(
    ({
      mode,
      savedName,
      errorText,
      namespace,
      userAgent,
      initialOpens,
      nativeWindow,
      expectedPrintPages,
    }) => {
      Object.defineProperty(navigator, "userAgent", {
        value: userAgent,
      });
      Object.defineProperty(globalThis, "isTauri", { value: true });
      if (namespace === "ios-bridge")
        Object.defineProperty(window, "__PDF_IOS_APP__", { value: true });
      if (nativeWindow)
        Object.defineProperty(globalThis, "__PDF_MULTI_WINDOW__", {
          value: true,
          configurable: false,
          writable: false,
        });
      const state: NativeSaveState = {
        calls: [],
        transactions: [],
        mode,
        pendingFinish: false,
        workerDirty: null,
        acknowledgements: 0,
        browserDownloads: 0,
        openQueue: initialOpens,
        openCalls: [],
        finishedOpens: [],
        workerOpens: 0,
        workerExports: 0,
        printCopies: 0,
        windowCalls: [],
        windowReports: [],
        windowLabel: nativeWindow?.label ?? "main",
        createdWindows: 0,
        closedWindows: 0,
        cancelledCloses: 0,
        closeRequests: 0,
        closeListenerCount: () =>
          [...listeners.values()].filter(
            (listener) =>
              listener.event === "tauri://close-requested" &&
              listener.target?.label === state.windowLabel,
          ).length,
        requestWindowClose: async () => {
          state.closeRequests++;
          for (const [id, listener] of listeners) {
            if (
              listener.event === "tauri://close-requested" &&
              listener.target?.label === state.windowLabel
            )
              await callbacks.get(listener.handler)?.({
                event: "tauri://close-requested",
                id,
                payload: null,
              });
          }
        },
        enqueueOpen: (request) => {
          if (!state.openQueue.some((item) => item.id === request.id))
            state.openQueue.push(request);
          state.wakeOpen();
        },
        wakeOpen: () => {
          for (const [id, listener] of listeners) {
            if (listener.event === "pdf-open-available")
              callbacks.get(listener.handler)?.({
                event: "pdf-open-available",
                id,
                payload: null,
              });
          }
        },
      };
      const callbacks = new Map<number, (event: unknown) => void>();
      const listeners = new Map<
        number,
        {
          event: string;
          handler: number;
          target?: { kind?: string; label?: string };
        }
      >();
      let sequence = 1;
      Object.defineProperty(globalThis, "__TAURI_EVENT_PLUGIN_INTERNALS__", {
        value: {
          unregisterListener: (_event: string, id: number) =>
            listeners.delete(id),
        },
      });
      Object.defineProperty(globalThis, "nativeSaveTest", { value: state });
      const observed = new WeakSet<Worker>();
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (
        message: unknown,
        options?: StructuredSerializeOptions | Transferable[],
      ) {
        if (!observed.has(this)) {
          observed.add(this);
          this.addEventListener(
            "message",
            ({ data }: MessageEvent<{ editor?: { dirty?: boolean } }>) => {
              if (typeof data.editor?.dirty === "boolean")
                state.workerDirty = data.editor.dirty;
            },
          );
        }
        if (
          message &&
          typeof message === "object" &&
          "type" in message &&
          message.type === "open"
        )
          state.workerOpens++;
        if (
          message &&
          typeof message === "object" &&
          "type" in message &&
          message.type === "export"
        )
          state.workerExports++;
        if (
          message &&
          typeof message === "object" &&
          "type" in message &&
          message.type === "print-copy"
        )
          state.printCopies++;
        if (
          message &&
          typeof message === "object" &&
          "type" in message &&
          message.type === "ack-export"
        ) {
          state.acknowledgements++;
          if (state.failAcknowledgement) {
            const id = "id" in message ? message.id : undefined;
            if (typeof id !== "number")
              throw Error("Expected an identified worker acknowledgement");
            queueMicrotask(() =>
              this.dispatchEvent(
                new MessageEvent("message", {
                  data: {
                    id,
                    error: "Synthetischer Fehler beim Exportstatus.",
                  },
                }),
              ),
            );
            return;
          }
        }
        return post.call(
          this,
          message,
          Array.isArray(options) ? { transfer: options } : options,
        );
      };
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) state.browserDownloads++;
        click.call(this);
      };
      Object.defineProperty(globalThis, "__TAURI_INTERNALS__", {
        value: {
          metadata: {
            currentWindow: { label: state.windowLabel },
            currentWebview: { label: state.windowLabel },
          },
          transformCallback: (callback: (event: unknown) => void) => {
            const id = sequence++;
            callbacks.set(id, callback);
            return id;
          },
          invoke: async (
            command: string,
            args: Record<string, unknown> = {},
          ) => {
            if (command === "plugin:event|listen") {
              const id = sequence++;
              listeners.set(id, {
                event: String(args.event),
                handler: Number(args.handler),
                target: args.target as
                  { kind?: string; label?: string } | undefined,
              });
              return id;
            }
            if (command === "plugin:event|unlisten") {
              listeners.delete(Number(args.eventId));
              return;
            }
            if (command.startsWith("plugin:pdf-open|")) {
              const clipboard = (globalThis as TestWindow).annotationIpc;
              if (
                nativeWindow &&
                clipboard &&
                command.includes("annotation_copy")
              )
                return clipboard(command, args);
              if (
                [
                  "new_pdf_window",
                  "report_window_state",
                  "close_pdf_window",
                  "cancel_window_close",
                ].some((action) => command === `plugin:pdf-open|${action}`)
              ) {
                if (!nativeWindow)
                  throw Error(
                    "Unexpected multiwindow IPC without native capability",
                  );
                state.windowCalls.push({
                  command,
                  args: structuredClone(args),
                });
                if (command.endsWith("|new_pdf_window")) state.createdWindows++;
                else if (command.endsWith("|report_window_state"))
                  state.windowReports.push(structuredClone(args));
                else if (command.endsWith("|close_pdf_window"))
                  state.closedWindows++;
                else state.cancelledCloses++;
                return;
              }
              state.openCalls.push({
                command,
                id: typeof args.id === "string" ? args.id : undefined,
                offset:
                  typeof args.offset === "number" ? args.offset : undefined,
              });
              if (
                command === "plugin:pdf-open|pick_pdf_open" &&
                namespace === "ios-bridge"
              ) {
                const picked = state.picked;
                state.picked = undefined;
                if (picked) state.enqueueOpen(picked);
                return;
              }
              const request = state.openQueue[0];
              if (command === "plugin:pdf-open|next_pdf_open") {
                if (!request) return null;
                return request.error
                  ? { id: request.id, error: request.error }
                  : {
                      id: request.id,
                      fileName: request.fileName,
                      byteLength: atob(request.base64).length,
                    };
              }
              if (!request || args.id !== request.id)
                throw Error("Unexpected native open transaction");
              if (command === "plugin:pdf-open|read_pdf_open") {
                const offset = Number(args.offset);
                const bytes = atob(request.base64);
                if (
                  !Number.isSafeInteger(offset) ||
                  offset < 0 ||
                  offset >= bytes.length
                )
                  throw Error("Unexpected native open offset");
                return {
                  offset,
                  base64: btoa(bytes.slice(offset, offset + 256 * 1024)),
                };
              }
              if (command === "plugin:pdf-open|finish_pdf_open") {
                state.finishedOpens.push(request.id);
                state.openQueue.shift();
                return;
              }
              throw Error("Unexpected native open IPC command");
            }
            state.calls.push(command);
            if (command === `plugin:${namespace}|begin_pdf_save`) {
              state.transactions.push({
                fileName: String(args.fileName),
                expected: Number(args.byteLength),
                received: 0,
                chunks: [],
              });
              return { token: "00000000-0000-4000-8000-000000000001" };
            }
            if (command === `plugin:${namespace}|append_pdf_save`) {
              const transfer = state.transactions.at(-1)!;
              const base64 = String(args.base64);
              if (Number(args.offset) !== transfer.received)
                throw Error("Unexpected native upload offset");
              const length = atob(base64).length;
              if (!length || length > 256 * 1024)
                throw Error("Unexpected native upload chunk size");
              transfer.chunks.push(base64);
              transfer.received += length;
              return { received: transfer.received };
            }
            if (command === `plugin:${namespace}|print_pdf`) {
              const transfer = state.transactions.at(-1)!;
              if (
                args.pageCount !== expectedPrintPages ||
                transfer.received !== transfer.expected
              )
                throw Error("Incomplete native print document");
              if (userAgent.includes("Windows NT")) {
                if (state.mode === "failure")
                  throw {
                    code: "print-preview-unavailable",
                    message:
                      "Die Windows-Druckansicht konnte nicht geöffnet werden.",
                  };
                return { status: "preview" };
              }
              return {
                status:
                  state.mode === "cancelled" ? "cancelled" : "dialog-opened",
              };
            }
            if (command === `plugin:${namespace}|finish_pdf_save`) {
              const transfer = state.transactions.at(-1)!;
              transfer.sourceId = args.sourceId as string | undefined;
              if (namespace === "ios-bridge")
                transfer.replaceOriginal = args.replaceOriginal === true;
              if (transfer.received !== transfer.expected)
                throw Error("Incomplete native upload");
              state.pendingFinish = true;
              return new Promise((resolve, reject) => {
                state.release = (outcome) => {
                  state.pendingFinish = false;
                  if (outcome === "failure") reject({ message: errorText });
                  else if (outcome === "cancelled")
                    resolve({ status: "cancelled" });
                  else
                    resolve({
                      status: "saved",
                      fileName:
                        nativeWindow?.savedFileName ??
                        (namespace === "ios-bridge"
                          ? transfer.fileName
                          : savedName),
                    });
                };
                if (state.mode !== "hold") state.release(state.mode);
              });
            }
            if (command === `plugin:${namespace}|abort_pdf_save`) return {};
            throw Error("Unexpected native IPC command");
          },
        },
      });
    },
    {
      mode,
      savedName,
      errorText,
      namespace,
      userAgent,
      initialOpens,
      nativeWindow,
      expectedPrintPages,
    },
  );
}
export async function state(page: Page) {
  return page.evaluate(() => {
    const value = (globalThis as TestWindow).nativeSaveTest;
    return {
      calls: value.calls,
      transactions: value.transactions,
      pendingFinish: value.pendingFinish,
      workerDirty: value.workerDirty,
      acknowledgements: value.acknowledgements,
      browserDownloads: value.browserDownloads,
      workerExports: value.workerExports,
      printCopies: value.printCopies,
    };
  });
}
export async function openAndEdit(page: Page) {
  await page.goto("");
  await page
    .getByLabel("PDF öffnen", { exact: true })
    .setInputFiles("artifacts/fixture.pdf");
  await expect(page.getByLabel("PDF-Seite 1", { exact: true })).toHaveAttribute(
    "data-rendered",
    "true",
  );
  await tool(page, "FreeText");
  const sheet = (await page.getByTestId("page-0").boundingBox())!;
  await page.mouse.click(
    sheet.x + sheet.width * 0.15,
    sheet.y + sheet.height * 0.4,
  );
  const dialog = page.getByRole("dialog", { name: "Textkommentar erstellen" });
  await dialog.getByLabel("Textkommentar", { exact: true }).fill(comment);
  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".annotation-list button")).toHaveCount(2);
  await expect.poll(async () => (await state(page)).workerDirty).toBe(true);
  await expect(
    page.getByRole("button", { name: /^PDF speichern( unter)? …$/ }),
  ).toBeEnabled();
}
export function saveButton(page: Page) {
  return page.getByRole("button", {
    name: "PDF speichern unter …",
    exact: true,
  });
}
export async function transferredPdf(
  page: Page,
  browserName: string,
  suffix: string,
) {
  const transfer = (await state(page)).transactions.at(-1)!;
  expect(transfer.fileName).toBe("fixture.pdf");
  const bytes = Buffer.concat(
    transfer.chunks.map((chunk) => Buffer.from(chunk, "base64")),
  );
  expect(bytes.length).toBe(transfer.expected);
  expect(bytes.length).toBe(transfer.received);
  const original = await readFile("artifacts/fixture.pdf");
  expect(bytes.subarray(0, original.length)).toEqual(original);
  const file = `artifacts/native-save-${suffix}-${browserName}.pdf`;
  await writeFile(file, bytes);
  const doc = new mupdf.PDFDocument(new Uint8Array(bytes));
  try {
    expect(doc.wasRepaired()).toBe(false);
    const p = doc.loadPage(0);
    try {
      const annotations = p.getAnnotations();
      expect(annotations).toHaveLength(2);
      const annotation = annotations.find((a) => a.getType() === "FreeText")!;
      expect(annotation.getContents()).toBe(comment);
      expect(annotation.getObject().get("AP", "N").isStream()).toBe(true);
      expect(
        annotations.find((a) => a.getType() === "Text")!.getContents(),
      ).toBe("Independent fixture note");
      expect(p.getObject().get("Annots", 1, "A", "URI").asString()).toBe(
        "https://example.invalid/never-followed",
      );
    } finally {
      p.destroy();
    }
  } finally {
    doc.destroy();
  }
  return file;
}
