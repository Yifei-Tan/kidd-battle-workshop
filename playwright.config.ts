import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  use: {
    baseURL: "http://127.0.0.1:3012",
    viewport: { width: 1440, height: 1000 },
    browserName: "chromium",
    channel: "msedge",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "npx tsx tests/e2e/server.ts",
    url: "http://127.0.0.1:3012/api/health",
    env: { PORT: "3012" },
    reuseExistingServer: false,
  },
});
