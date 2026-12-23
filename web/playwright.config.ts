import { defineConfig, devices } from "@playwright/test";

const port = process.env.PORT ?? "4180";
// The Pages build has a base path, the local build does not. See next.config.ts.
const url = `http://localhost:${port}${process.env.GITHUB_ACTIONS === "true" ? "/3d-lab/" : "/"}`;

export default defineConfig({
  testDir: "test/browser",
  forbidOnly: Boolean(process.env.CI),
  workers: 2,
  timeout: 60_000,
  use: { baseURL: url },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "bun run preview",
    env: { PORT: port },
    url,
    reuseExistingServer: false,
  },
});
