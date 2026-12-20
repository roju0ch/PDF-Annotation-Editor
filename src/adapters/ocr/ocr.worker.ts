import createCore from "tesseract.js-core/tesseract-core-lstm.js";
import wasm from "tesseract.js-core/tesseract-core-lstm.wasm?url&inline";
import german from "@tesseract.js-data/deu/4.0.0_best_int/deu.traineddata.gz?url&inline";
import type { OcrImage } from "../pdf/types";
import type { OcrWord } from "../../core/annotations/model";

// Both assets are part of the app. Passing wasmBinary bypasses Emscripten's
// loader, including its fallback requests. No language cache or file URLs.
function decode(url: string) {
  const binary = atob(url.slice(url.indexOf(",") + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function recognize({ pixels, width, height, scale }: OcrImage) {
  const core = await createCore({
    wasmBinary: decode(wasm),
    TesseractProgress: (progress) => self.postMessage({ progress }),
    printErr: () => {},
  });
  const stream = new Blob([decode(german)])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  core.FS.writeFile(
    "/deu.traineddata",
    new Uint8Array(await new Response(stream).arrayBuffer()),
  );
  const api = new core.TessBaseAPI();
  if (api.Init("/", "deu", core.OEM_LSTM_ONLY)) throw new Error();
  api.SetPageSegMode(core.PSM_SPARSE_TEXT);
  const pointer = core._malloc(pixels.length);
  if (!pointer) throw new Error();
  core.HEAPU8.set(pixels, pointer);
  api.SetImage(pointer, width, height, 1, width);
  api.SetSourceResolution(Math.max(70, Math.round(72 * scale)));
  if (api.Recognize(null)) throw new Error();
  const words: OcrWord[] = [];
  for (const row of api.GetTSVText(0).split("\n")) {
    // Tesseract TSV level 5 contains individual words and their pixel boxes.
    if (!row.startsWith("5\t")) continue;
    const fields = row.split("\t");
    const [x, y, w, h, confidence] = fields.slice(6, 11).map(Number);
    const text = fields[11]?.trim();
    if (!text || confidence < 30 || w < 1 || h < 1) continue;
    words.push({
      text,
      rect: [x / scale, y / scale, (x + w) / scale, (y + h) / scale],
    });
  }
  return words;
}

// Exactly one invocation per worker. Termination releases the complete WASM
// heap and in-memory filesystem, including on cancellation during Recognize.
self.onmessage = ({ data }: MessageEvent<OcrImage>) => {
  recognize(data).then(
    (words) => self.postMessage({ words }),
    () => self.postMessage({ error: true }),
  );
};
