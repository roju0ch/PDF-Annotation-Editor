import { defineConfig } from "@playwright/test";
const requestedBrowser = process.env.PLAYWRIGHT_BROWSER;
const browserName =
  requestedBrowser === "firefox" || requestedBrowser === "webkit"
    ? requestedBrowser
    : "chromium";
export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  use: {
    browserName,
    baseURL: "http://127.0.0.1:4173/PDF-Annotation-Editor/",
    viewport: { width: 1440, height: 900 },
    launchOptions:
      process.env.CHROMIUM_PATH && browserName === "chromium"
        ? { executablePath: process.env.CHROMIUM_PATH }
        : {},
  },
  webServer: {
    command:
      "npm run build && npm run preview -- --port 4173 --base /PDF-Annotation-Editor/",
    url: "http://127.0.0.1:4173/PDF-Annotation-Editor/",
    reuseExistingServer: false,
  },
  reporter: process.env.CI
    ? [["github"], ["list"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
});
