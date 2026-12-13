/**
 * Find Playwright Chromium for Mokun's own runtime — never the user project.
 *
 * Browsers live under PLAYWRIGHT_BROWSERS_PATH: the copy the app ships
 * (`$MOKUN_RESOURCES/ms-playwright` — staged by `scripts/stage-chromium.mjs`
 * for the Tauri sidecar, by `bundle-runtime.sh` for the macOS app) when it holds
 * the revision this Playwright launches, else Playwright's own per-user cache.
 * Without a shipped copy the first launch downloads it (`chromium-install.ts`).
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Playwright's registry folders for the browsers a Chromium launch needs. */
const CHROMIUM_REGISTRY_PREFIXES = ["chromium-", "chromium_headless_shell-"] as const;

/**
 * The browsers folder to adopt: an explicit PLAYWRIGHT_BROWSERS_PATH wins;
 * else the first shipped folder that holds a complete install of `revision`
 * (any complete Chromium when the revision is unknown). A shipped folder
 * without it is skipped — pointing Playwright there would only make a
 * fallback download write into the (read-only) app resources.
 */
export function selectBundledBrowsersPath(input: {
  explicit: string | undefined;
  candidates: readonly string[];
  revision: string | undefined;
  holdsChromium: (root: string, revision: string | undefined) => boolean;
}): string | undefined {
  const explicit = input.explicit?.trim();
  if (explicit) return explicit;
  return input.candidates.find((candidate) => input.holdsChromium(candidate, input.revision));
}

/** Both registry folders of `revision` (any revision when unknown) carry Playwright's completion marker. */
export function holdsCompleteChromium(root: string, revision: string | undefined): boolean {
  let names: string[];
  try {
    names = readdirSync(root);
  } catch (error) {
    noteSuppressedError("ensure-browsers.holdsCompleteChromium", error, "probe");
    return false;
  }
  return CHROMIUM_REGISTRY_PREFIXES.every((prefix) =>
    names.some(
      (name) =>
        name.startsWith(prefix) &&
        (revision === undefined || name === `${prefix}${revision}`) &&
        existsSync(path.join(root, name, "INSTALLATION_COMPLETE"))
    )
  );
}

/** Chromium revision the installed Playwright launches (`playwright-core/browsers.json`). */
export function playwrightChromiumRevision(): string | undefined {
  try {
    const require = createRequire(import.meta.url);
    const coreRoot = path.dirname(require.resolve("playwright-core/package.json"));
    const manifest = JSON.parse(readFileSync(path.join(coreRoot, "browsers.json"), "utf8")) as {
      browsers?: { name?: string; revision?: string }[];
    };
    return manifest.browsers?.find((browser) => browser.name === "chromium")?.revision;
  } catch (error) {
    noteSuppressedError("ensure-browsers.playwrightChromiumRevision", error, "probe");
    return undefined;
  }
}

/** Prefer Chromium shipped with the app when it holds the revision Playwright launches. */
export function applyBundledPlaywrightBrowsersPath(): string | undefined {
  const selected = selectBundledBrowsersPath({
    explicit: process.env.PLAYWRIGHT_BROWSERS_PATH,
    candidates: bundledBrowserCandidates(),
    revision: playwrightChromiumRevision(),
    holdsChromium: holdsCompleteChromium
  });
  if (selected) process.env.PLAYWRIGHT_BROWSERS_PATH = selected;
  return selected;
}

function bundledBrowserCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const candidates: string[] = [];
  const resources = env.MOKUN_RESOURCES?.trim();
  if (resources) candidates.push(path.join(resources, "ms-playwright"));
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    // dist/tools/browser-verify → …/runtime → Resources/ms-playwright
    candidates.push(path.resolve(here, "../../../../ms-playwright"));
    candidates.push(path.resolve(here, "../../../../../ms-playwright"));
  } catch (error) {
    noteSuppressedError("ensure-browsers.bundledBrowserCandidates", error, "probe");
  }
  if (typeof process.execPath === "string" && process.execPath.length > 0) {
    // Bundled node lives in Resources/; browsers beside it.
    candidates.push(path.resolve(path.dirname(process.execPath), "ms-playwright"));
  }
  return candidates;
}

/**
 * Where `playwright install` puts browsers without PLAYWRIGHT_BROWSERS_PATH —
 * Playwright's own `defaultRegistryDirectory` (XDG cache on Linux,
 * %LOCALAPPDATA% on Windows), so executable lookups find a first-use download.
 */
export function playwrightDefaultBrowsersPath(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): string | undefined {
  if (platform === "linux") {
    return path.join(env.XDG_CACHE_HOME?.trim() || path.join(home, ".cache"), "ms-playwright");
  }
  if (platform === "darwin") return path.join(home, "Library", "Caches", "ms-playwright");
  if (platform === "win32") {
    return path.join(
      env.LOCALAPPDATA?.trim() || path.join(home, "AppData", "Local"),
      "ms-playwright"
    );
  }
  return undefined;
}

/**
 * Playwright 1.49+ ships `Google Chrome for Testing.app`, not `Chromium.app`.
 * Donsetch's built-in lookup still prefers `/Applications/Google Chrome.app`
 * then the old Chromium.app layout — pin `DONGHOST_CHROME` at this path so
 * research fetches use Mokun's bundled browser instead of the user's Chrome.
 */
const PLAYWRIGHT_CHROMIUM_RELATIVE_EXES = [
  "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
  "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
  "chrome-linux64/chrome",
  "chrome-linux-arm64/chrome",
  "chrome-linux/chrome",
  "chrome-win64/chrome.exe",
  "chrome-win/chrome.exe"
];

function playwrightBrowserSearchRoots(): string[] {
  const roots: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string | undefined): void => {
    const trimmed = candidate?.trim();
    if (!trimmed) return;
    const resolved = path.resolve(trimmed);
    if (seen.has(resolved) || !existsSync(resolved)) return;
    seen.add(resolved);
    roots.push(resolved);
  };
  add(process.env.PLAYWRIGHT_BROWSERS_PATH);
  for (const candidate of bundledBrowserCandidates()) add(candidate);
  add(playwrightDefaultBrowsersPath());
  return roots;
}

function chromiumRevisionOrder(name: string): number {
  const match = /^chromium-(\d+)$/.exec(name);
  return match ? Number(match[1]) : -1;
}

function isRegularFile(candidate: string): boolean {
  try {
    return statSync(candidate).isFile();
  } catch (error) {
    noteSuppressedError("ensure-browsers.isRegularFile", error, "probe");
    return false;
  }
}

function findChromiumExecutableUnder(root: string): string | undefined {
  let revisions: string[] = [];
  try {
    revisions = readdirSync(root).filter((name) => name.startsWith("chromium-"));
  } catch (error) {
    noteSuppressedError("ensure-browsers.findChromiumExecutableUnder", error, "probe");
    return undefined;
  }
  revisions.sort((a, b) => chromiumRevisionOrder(b) - chromiumRevisionOrder(a));
  for (const revision of revisions) {
    for (const relative of PLAYWRIGHT_CHROMIUM_RELATIVE_EXES) {
      const executable = path.join(root, revision, relative);
      if (isRegularFile(executable)) return executable;
    }
  }
  return undefined;
}

/** Absolute Chrome/Chromium binary under Mokun's Playwright browsers path. */
export function resolvePlaywrightChromiumExecutable(): string | undefined {
  for (const root of playwrightBrowserSearchRoots()) {
    const found = findChromiumExecutableUnder(root);
    if (found) return found;
  }
  return undefined;
}

export function resolvePlaywrightPackageRoot(): string | null {
  const require = createRequire(import.meta.url);
  for (const pkg of ["playwright", "playwright-core"] as const) {
    try {
      return path.dirname(require.resolve(`${pkg}/package.json`));
    } catch (error) {
      noteSuppressedError("ensure-browsers.resolvePlaywrightPackageRoot", error, "probe");
    }
  }
  return null;
}
