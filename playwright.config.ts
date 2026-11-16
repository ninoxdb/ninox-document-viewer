import { defineConfig, devices } from "@playwright/test";

const PORT = 4321;
const isCI = Boolean(process.env.CI);

/** Specs tagged `@mobile` cover the phone layout and run only on the phone-sized projects. */
const MOBILE_TAG = /@mobile/;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 2 : undefined,
  reporter: isCI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "en-US",
    acceptDownloads: true,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !isCI,
    timeout: 120_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] }, grepInvert: MOBILE_TAG },
    { name: "firefox", use: { ...devices["Desktop Firefox"] }, grepInvert: MOBILE_TAG },
    { name: "webkit", use: { ...devices["Desktop Safari"] }, grepInvert: MOBILE_TAG },
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] }, grep: MOBILE_TAG },
    { name: "mobile-webkit", use: { ...devices["iPhone 14"] }, grep: MOBILE_TAG },
  ],
});
