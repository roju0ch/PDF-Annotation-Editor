import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { buildInfo } from "./scripts/buildInfo.ts";

const info = buildInfo(process.env);
export default defineConfig({
  define: { __BUILD_INFO__: JSON.stringify(info) },
  plugins: [
    react(),
    {
      name: "build-info",
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "build-info.json",
          source: JSON.stringify(info, null, 2) + "\n",
        });
      },
    },
  ],
  base: "./",
  build: { target: "esnext" },
  worker: { format: "es" },
  optimizeDeps: {
    exclude: ["mupdf"],
    // Avoid reloading an open document when Vite first encounters the OCR worker.
    include: ["tesseract.js-core/tesseract-core-lstm.js"],
  },
});
