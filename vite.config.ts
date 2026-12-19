import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  base: "./",
  build: { target: "esnext" },
  worker: { format: "es" },
  optimizeDeps: {
    exclude: ["mupdf"],
    // Avoid reloading an open document when Vite first encounters the OCR worker.
    include: ["tesseract.js-core/tesseract-core-lstm.js"],
  },
});
