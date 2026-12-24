/** The device view of workspace_browser_verify: argument reading and the page's real viewport. */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { disposeAllWarmBrowsers } from "./warm-session.js";
import { workspaceBrowserVerifyFromArgs } from "../workspace/workspace-browser-verify.js";
import { parseVerifyColorScheme, parseVerifyDevice, verifyDeviceContext } from "./verify-device.js";

function chromiumAvailable(): boolean {
  try {
    const require = createRequire(import.meta.url);
    const { chromium } = require("playwright") as typeof import("playwright");
    return existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

afterAll(async () => {
  await disposeAllWarmBrowsers();
});

describe("verify device presets", () => {
  it("reads a device name, treats absence as the default window and flags anything else", () => {
    expect(parseVerifyDevice("phone")).toBe("phone");
    expect(parseVerifyDevice("desktop")).toBe("desktop");
    expect(parseVerifyDevice(undefined)).toBeUndefined();
    expect(parseVerifyDevice("")).toBeUndefined();
    expect(parseVerifyDevice("fit")).toBe("invalid");
    expect(parseVerifyDevice("mobile")).toBe("invalid");
    expect(parseVerifyDevice(390)).toBe("invalid");
  });

  it("derives the context from the Design preview presets, touch without mobile zoom-out", () => {
    expect(verifyDeviceContext("phone")).toEqual({
      viewport: { width: 390, height: 844 },
      isMobile: false,
      hasTouch: true
    });
    expect(verifyDeviceContext("tablet")).toMatchObject({ isMobile: false, hasTouch: true });
    expect(verifyDeviceContext("desktop")).toEqual({
      viewport: { width: 1280, height: 800 },
      isMobile: false,
      hasTouch: false
    });
  });

  it("refuses an unknown device instead of silently using the default window", async () => {
    const root = makeTempDirSync("mokun-verify-device-");
    const result = JSON.parse(await workspaceBrowserVerifyFromArgs(root, { device: "watch" })) as {
      success: boolean;
      summary: string;
    };
    expect(result.success).toBe(false);
    expect(result.summary).toContain("phone, tablet, desktop");
  });
});

describe("verify color scheme", () => {
  it("reads light and dark, treats absence as the browser's own and flags anything else", () => {
    expect(parseVerifyColorScheme("light")).toBe("light");
    expect(parseVerifyColorScheme("dark")).toBe("dark");
    expect(parseVerifyColorScheme(undefined)).toBeUndefined();
    expect(parseVerifyColorScheme("")).toBeUndefined();
    expect(parseVerifyColorScheme("no-preference")).toBe("invalid");
    expect(parseVerifyColorScheme(true)).toBe("invalid");
  });

  it("refuses an unknown color scheme instead of silently dropping it", async () => {
    const root = makeTempDirSync("mokun-verify-scheme-");
    const result = JSON.parse(
      await workspaceBrowserVerifyFromArgs(root, { color_scheme: "sepia" })
    ) as { success: boolean; summary: string };
    expect(result.success).toBe(false);
    expect(result.summary).toContain("light, dark");
  });
});

describe.skipIf(!chromiumAvailable())("verify color scheme (Chromium)", () => {
  it("loads the page with the requested prefers-color-scheme and leaves the default alone", async () => {
    const root = makeTempDirSync("mokun-verify-scheme-");
    mkdirSync(path.join(root, "site"), { recursive: true });
    writeFileSync(
      path.join(root, "site", "index.html"),
      "<!doctype html><html><head><style>body{background:rgb(255,255,255)}@media (prefers-color-scheme: dark){body{background:rgb(0,0,0)}}</style></head><body><p>hi</p></body></html>"
    );
    const run = async (extra: Record<string, unknown>, background: string) =>
      JSON.parse(
        await workspaceBrowserVerifyFromArgs(root, {
          html_path: "site/index.html",
          auto_behavioral_recipe: false,
          evaluate: [`getComputedStyle(document.body).backgroundColor === "${background}"`],
          ...extra
        })
      ) as { success: boolean; color_scheme?: string };
    const dark = await run({ color_scheme: "dark" }, "rgb(0, 0, 0)");
    expect(dark.success).toBe(true);
    expect(dark.color_scheme).toBe("dark");
    const light = await run({ color_scheme: "light" }, "rgb(255, 255, 255)");
    expect(light.success).toBe(true);
    const plain = await run({}, "rgb(255, 255, 255)");
    expect(plain.success).toBe(true);
    expect(plain.color_scheme).toBeUndefined();
  });
});

describe.skipIf(!chromiumAvailable())("verify device (Chromium)", () => {
  it("loads the page at the device's width and reports the viewport", async () => {
    const root = makeTempDirSync("mokun-verify-device-");
    mkdirSync(path.join(root, "site"), { recursive: true });
    writeFileSync(
      path.join(root, "site", "index.html"),
      '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><p>hi</p></body></html>'
    );
    const run = async (device: string) =>
      JSON.parse(
        await workspaceBrowserVerifyFromArgs(root, {
          html_path: "site/index.html",
          device,
          auto_behavioral_recipe: false,
          evaluate: [
            `window.innerWidth === ${device === "phone" ? 390 : 1280}`,
            `matchMedia("(pointer: coarse)").matches === ${device === "phone"}`
          ]
        })
      ) as { success: boolean; device: string; viewport: { width: number; height: number } };
    const phone = await run("phone");
    expect(phone.success).toBe(true);
    expect(phone.device).toBe("phone");
    expect(phone.viewport).toEqual({ width: 390, height: 844 });
    const desktop = await run("desktop");
    expect(desktop.success).toBe(true);
    expect(desktop.viewport).toEqual({ width: 1280, height: 800 });
  });

  it("measures a page that is wider than the phone instead of zooming it out", async () => {
    const root = makeTempDirSync("mokun-verify-device-");
    mkdirSync(path.join(root, "site"), { recursive: true });
    const head = '<meta name="viewport" content="width=device-width, initial-scale=1">';
    writeFileSync(
      path.join(root, "site", "wide.html"),
      `<!doctype html><html><head>${head}</head><body style="margin:0"><div style="width:700px">wide table</div></body></html>`
    );
    writeFileSync(
      path.join(root, "site", "fits.html"),
      `<!doctype html><html><head>${head}</head><body><p>fits</p></body></html>`
    );
    const run = async (file: string) =>
      JSON.parse(
        await workspaceBrowserVerifyFromArgs(root, {
          html_path: `site/${file}`,
          device: "phone",
          auto_behavioral_recipe: false,
          evaluate: ["window.innerWidth === 390"]
        })
      ) as {
        success: boolean;
        device_overflow?: {
          viewport_width: number;
          scroll_width: number;
          horizontal_overflow: boolean;
        };
      };
    const wide = await run("wide.html");
    expect(wide.success).toBe(true);
    expect(wide.device_overflow).toEqual({
      viewport_width: 390,
      scroll_width: 700,
      horizontal_overflow: true,
      culprits: ["div to 700 px"]
    });
    const fits = await run("fits.html");
    expect(fits.device_overflow).toMatchObject({ viewport_width: 390, horizontal_overflow: false });
  });
});
