import OcrWorker from "./ocr.worker.ts?worker&inline";
import type { OcrImage } from "../pdf/types";
import type { OcrWord } from "../../core/annotations/model";

type Result = { progress: number } | { words: OcrWord[] } | { error: true };

export async function recognize(
  image: OcrImage,
  signal: AbortSignal,
  progress: (value: number) => void,
) {
  signal.throwIfAborted();
  const worker = new OcrWorker();
  let timer: number | undefined;
  try {
    return await new Promise<OcrWord[]>((resolve, reject) => {
      const fail = () =>
        reject(new Error("Die lokale Texterkennung ist fehlgeschlagen."));
      worker.onerror = worker.onmessageerror = fail;
      signal.onabort = () => reject(signal.reason);
      timer = window.setTimeout(
        () => reject(new Error("Zeitlimit der Texterkennung erreicht.")),
        90_000,
      );
      worker.onmessage = ({ data }: MessageEvent<Result>) => {
        if ("progress" in data) progress(data.progress);
        else if ("words" in data) resolve(data.words);
        else fail();
      };
      worker.postMessage(image, [image.pixels.buffer]);
    });
  } finally {
    clearTimeout(timer);
    signal.onabort = null;
    worker.terminate();
  }
}
