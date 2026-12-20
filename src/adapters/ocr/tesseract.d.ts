// The Emscripten package ships no TypeScript declarations. Only expose the
// single-image LSTM interface used by our disposable worker.
declare module "tesseract.js-core/tesseract-core-lstm.js" {
  export default function createCore(options: {
    wasmBinary: Uint8Array;
    TesseractProgress: (percent: number) => void;
    printErr: () => void;
  }): Promise<{
    FS: { writeFile(path: string, data: Uint8Array): void };
    OEM_LSTM_ONLY: number;
    PSM_SPARSE_TEXT: number;
    HEAPU8: Uint8Array;
    _malloc(length: number): number;
    TessBaseAPI: new () => {
      Init(path: string, language: string, mode: number): number;
      SetPageSegMode(mode: number): void;
      SetImage(
        pointer: number,
        width: number,
        height: number,
        channels: number,
        stride: number,
      ): void;
      SetSourceResolution(dpi: number): void;
      Recognize(monitor: null): number;
      GetTSVText(page: number): string;
    };
  }>;
}
