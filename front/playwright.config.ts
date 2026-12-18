import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

process.env.E2E_PASSWORD ??= randomBytes(32).toString("hex");

process.env.E2E_INBOX ??= join(tmpdir(), "hana-mail-" + randomBytes(16).toString("hex") + ".txt");

const isolated = process.env.E2E === "1";
const port = isolated ? 13001 : 3000;
const baseURL = "http://127.0.0.1:" + port;
const maintenancePort = port + 1;

export default defineConfig({
  testDir: "./tests",
  use: {
    baseURL,
    channel: process.env.BROWSER_CHANNEL,
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "uv run --directory ../backend --frozen python -m tests.e2e",
      url: "http://127.0.0.1:" + (isolated ? 18001 : 8000) + "/api/v1/ready",
      reuseExistingServer: false,
    },
    {
      command: "pnpm start --hostname 127.0.0.1 --port " + port,
      env: { MAINTENANCE: "false" },
      url: baseURL,
      reuseExistingServer: false,
    },
    {
      command: "pnpm start --hostname 127.0.0.1 --port " + maintenancePort,
      env: { MAINTENANCE: "true" },
      url: "http://127.0.0.1:" + maintenancePort,
      reuseExistingServer: false,
    },
  ],
});
