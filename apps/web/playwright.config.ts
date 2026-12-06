import { defineConfig } from "@playwright/test";
const baseURL = process.env.RELAY360_E2E_URL ?? "http://127.0.0.1:3170";
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  use: {
    baseURL,
    channel: "chrome",
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: process.env.RELAY360_E2E_URL
    ? undefined
    : {
        command: "npm run start",
        url: `${baseURL}/healthz`,
        reuseExistingServer: false,
        env: { PORT: "3170", RELAY360_DELIVERY_MODE: "simulate" },
      },
});
