import { defineConfig } from "@playwright/test";
export default defineConfig({
  outputDir: "test-results/browser",
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:3037",
    viewport: { width: 1440, height: 1000 },
    browserName: "chromium",
    channel: "msedge",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node --import tsx tests/e2e/server.ts",
    url: "http://127.0.0.1:3037/api/health",
    env: { PTCG_DATA_DIR: "data/e2e-binder", PORT: "3037" },
    reuseExistingServer: false,
  },
});
