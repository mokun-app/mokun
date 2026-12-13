/**
 * WebdriverIO configuration for the Mokun Tauri desktop shell.
 *
 * Connects to an already-running `tauri-driver` (default 127.0.0.1:4444),
 * which proxies to WebKitWebDriver (Linux) or msedgedriver (Windows).
 * macOS is unsupported by tauri-driver — see e2e/README.md.
 */

import { appBinaryPath } from "./fixtures/runtime-fixture.js";

export const config: WebdriverIO.Config = {
  runner: "local",
  specs: ["./*.e2e.ts"],
  maxInstances: 1,
  hostname: process.env.TAURI_DRIVER_HOST ?? "127.0.0.1",
  port: Number(process.env.TAURI_DRIVER_PORT ?? 4444),
  capabilities: [
    {
      "tauri:options": {
        application: appBinaryPath()
      }
    } as WebdriverIO.Capabilities
  ],
  framework: "mocha",
  mochaOpts: {
    ui: "bdd",
    timeout: 120_000
  },
  reporters: ["spec"],
  logLevel: "warn",
  waitforTimeout: 15_000,
  // The shared selectors (e.g. `[role="status"]`) are first-match lookups.
  strictSelectors: false,
  connectionRetryTimeout: 180_000,
  connectionRetryCount: 1
};
