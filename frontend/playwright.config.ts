import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

const venv = ["../backend/.venv/Scripts/python.exe", "../backend/.venv/bin/python"].find((p) => existsSync(p));
const python = process.env.PYTHON ?? (venv ? `"${venv.replace("../backend/", "")}"` : "python");

/** Browser tests against the built site and the real API (with stand-in models). Build first: npm run build */
export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 2,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  projects: [
    { name: "chromium-1366", use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 768 } } },
    { name: "chromium-390", use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "firefox-1366", use: { ...devices["Desktop Firefox"], viewport: { width: 1366, height: 768 } } },
    { name: "firefox-390", use: { ...devices["Desktop Firefox"], viewport: { width: 390, height: 844 } } },
  ],
  webServer: [
    { command: `${python} -m tests.e2e_server 8099`, cwd: "../backend", url: "http://127.0.0.1:8099/api/health", timeout: 60_000 },
    { command: "npx vite preview", url: "http://localhost:4173", env: { E2E_API: "http://127.0.0.1:8099" }, timeout: 30_000 },
  ],
});
