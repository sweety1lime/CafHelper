import { defineConfig } from "@playwright/test";

// Интерфейс гоняется в установленном Edge: Tauri в Windows рендерит окно через
// WebView2, а это тот же движок. Нативная часть Tauri подменяется заглушкой
// из e2e/tauri-mock.ts.
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? "github" : "list",
  use: {
    browserName: "chromium",
    channel: "msedge",
    baseURL: "http://127.0.0.1:1420",
    // размер окна оверлея из src-tauri/tauri.conf.json
    viewport: { width: 460, height: 660 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:1420",
    reuseExistingServer: !process.env.CI,
  },
});
