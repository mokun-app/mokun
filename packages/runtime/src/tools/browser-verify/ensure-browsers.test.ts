import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  holdsCompleteChromium,
  playwrightDefaultBrowsersPath,
  resolvePlaywrightChromiumExecutable,
  selectBundledBrowsersPath
} from "./ensure-browsers.js";
import { makeTempDirSync } from "@mokun/core/test-support";

const savedBrowsersPath = { value: undefined as string | undefined, pinned: false };

afterEach(() => {
  if (!savedBrowsersPath.pinned) return;
  if (savedBrowsersPath.value === undefined) delete process.env.PLAYWRIGHT_BROWSERS_PATH;
  else process.env.PLAYWRIGHT_BROWSERS_PATH = savedBrowsersPath.value;
  savedBrowsersPath.pinned = false;
  savedBrowsersPath.value = undefined;
});

function pinBrowsersPath(value: string): void {
  if (!savedBrowsersPath.pinned) {
    savedBrowsersPath.value = process.env.PLAYWRIGHT_BROWSERS_PATH;
    savedBrowsersPath.pinned = true;
  }
  process.env.PLAYWRIGHT_BROWSERS_PATH = value;
}

function makeBrowsersTree(relativeExe: string): { root: string; exe: string } {
  const root = makeTempDirSync("mokun-pw-browsers-");
  const exe = path.join(root, "chromium-1234", relativeExe);
  mkdirSync(path.dirname(exe), { recursive: true });
  writeFileSync(exe, "fake-chrome");
  return { root, exe };
}

describe("resolvePlaywrightChromiumExecutable", () => {
  it("prefers Google Chrome for Testing under PLAYWRIGHT_BROWSERS_PATH", () => {
    const { root, exe } = makeBrowsersTree(
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
    );
    pinBrowsersPath(root);
    expect(resolvePlaywrightChromiumExecutable()).toBe(exe);
    rmSync(root, { recursive: true, force: true });
  });

  it("falls back to the legacy Chromium.app layout", () => {
    const { root, exe } = makeBrowsersTree("chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium");
    pinBrowsersPath(root);
    expect(resolvePlaywrightChromiumExecutable()).toBe(exe);
    rmSync(root, { recursive: true, force: true });
  });

  it("picks the newest chromium-* revision when several exist", () => {
    const root = makeTempDirSync("mokun-pw-browsers-");
    const older = path.join(
      root,
      "chromium-100",
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
    );
    const newer = path.join(
      root,
      "chromium-1234",
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
    );
    mkdirSync(path.dirname(older), { recursive: true });
    mkdirSync(path.dirname(newer), { recursive: true });
    writeFileSync(older, "old");
    writeFileSync(newer, "new");
    pinBrowsersPath(root);
    expect(resolvePlaywrightChromiumExecutable()).toBe(newer);
    rmSync(root, { recursive: true, force: true });
  });

  it("finds the Linux arm64 Chrome for Testing layout", () => {
    const { root, exe } = makeBrowsersTree("chrome-linux-arm64/chrome");
    pinBrowsersPath(root);
    expect(resolvePlaywrightChromiumExecutable()).toBe(exe);
    rmSync(root, { recursive: true, force: true });
  });
});

describe("selectBundledBrowsersPath", () => {
  const holds =
    (complete: Record<string, string>) =>
    (root: string, revision: string | undefined): boolean =>
      root in complete && (revision === undefined || complete[root] === revision);

  it("keeps an explicit PLAYWRIGHT_BROWSERS_PATH", () => {
    expect(
      selectBundledBrowsersPath({
        explicit: " /custom ",
        candidates: ["/app/ms-playwright"],
        revision: "1243",
        holdsChromium: holds({ "/app/ms-playwright": "1243" })
      })
    ).toBe("/custom");
  });

  it("adopts the first shipped folder that holds the revision Playwright launches", () => {
    expect(
      selectBundledBrowsersPath({
        explicit: undefined,
        candidates: ["/resources/ms-playwright", "/runtime/ms-playwright"],
        revision: "1243",
        holdsChromium: holds({
          "/resources/ms-playwright": "1200",
          "/runtime/ms-playwright": "1243"
        })
      })
    ).toBe("/runtime/ms-playwright");
  });

  it("leaves Playwright on its user cache when no shipped folder can serve the launch", () => {
    // An empty or stale resources folder must not become the target of a first-use download.
    expect(
      selectBundledBrowsersPath({
        explicit: "",
        candidates: ["/resources/ms-playwright"],
        revision: "1243",
        holdsChromium: holds({ "/resources/ms-playwright": "1200" })
      })
    ).toBeUndefined();
  });

  it("reads both registry folders and their completion markers from disk", () => {
    const root = makeTempDirSync("mokun-pw-bundled-");
    for (const folder of ["chromium-1243", "chromium_headless_shell-1243"]) {
      mkdirSync(path.join(root, folder), { recursive: true });
    }
    writeFileSync(path.join(root, "chromium-1243", "INSTALLATION_COMPLETE"), "");
    expect(holdsCompleteChromium(root, "1243")).toBe(false);
    writeFileSync(path.join(root, "chromium_headless_shell-1243", "INSTALLATION_COMPLETE"), "");
    expect(holdsCompleteChromium(root, "1243")).toBe(true);
    expect(holdsCompleteChromium(root, undefined)).toBe(true);
    expect(holdsCompleteChromium(root, "1250")).toBe(false);
    expect(holdsCompleteChromium(path.join(root, "missing"), "1243")).toBe(false);
  });
});

describe("playwrightDefaultBrowsersPath", () => {
  const home = "/home/ada";

  it("follows Playwright's XDG cache on Linux", () => {
    expect(playwrightDefaultBrowsersPath("linux", {}, home)).toBe(
      path.join(home, ".cache", "ms-playwright")
    );
    expect(playwrightDefaultBrowsersPath("linux", { XDG_CACHE_HOME: "/xdg" }, home)).toBe(
      path.join("/xdg", "ms-playwright")
    );
  });

  it("uses %LOCALAPPDATA% on Windows", () => {
    expect(playwrightDefaultBrowsersPath("win32", { LOCALAPPDATA: "/local" }, home)).toBe(
      path.join("/local", "ms-playwright")
    );
    expect(playwrightDefaultBrowsersPath("win32", {}, home)).toBe(
      path.join(home, "AppData", "Local", "ms-playwright")
    );
  });

  it("uses Library/Caches on macOS", () => {
    expect(playwrightDefaultBrowsersPath("darwin", {}, home)).toBe(
      path.join(home, "Library", "Caches", "ms-playwright")
    );
  });
});
