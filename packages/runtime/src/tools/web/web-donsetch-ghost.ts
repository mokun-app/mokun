/**
 * The browser donsetch escalates to (tier 2, "ghost"), per platform: which
 * Chromium it runs, the switches it gets, where its profile lives, and its
 * sandbox. Everything here fails open: without a pin donsetch looks for a
 * browser itself, and a ghost that cannot start only costs the escalation.
 */

import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { resolvePlaywrightChromiumExecutable } from "../browser-verify/ensure-browsers.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Point donsetch's state at `home`. donsetch keeps all of it under
 * `dirs::cache_dir()/donsetch`: `$HOME/Library/Caches` on macOS,
 * `$XDG_CACHE_HOME` or else `$HOME/.cache` on Linux — so a user's own
 * XDG_CACHE_HOME is replaced too, or the state would land in their cache.
 * Windows asks the shell for the Local AppData known folder, which no
 * environment variable moves: there the state stays in `%LOCALAPPDATA%\donsetch`.
 */
export function redirectDonsetchState(
  env: NodeJS.ProcessEnv,
  home: string,
  platform: NodeJS.Platform = process.platform
): void {
  env.HOME = home;
  if (platform === "linux") env.XDG_CACHE_HOME = path.join(home, ".cache");
}

/** Where donsetch keeps its cache and ghost profile under `env`; undefined where unknown. */
export function donsetchCacheDir(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform
): string | undefined {
  const home = env.HOME?.trim();
  if (platform === "darwin")
    return home ? path.join(home, "Library", "Caches", "donsetch") : undefined;
  if (platform === "linux") {
    const cache = env.XDG_CACHE_HOME?.trim() || (home ? path.join(home, ".cache") : undefined);
    return cache ? path.join(cache, "donsetch") : undefined;
  }
  if (platform === "win32") {
    const local = env.LOCALAPPDATA?.trim();
    return local ? path.win32.join(local, "donsetch") : undefined;
  }
  return undefined;
}

/** A kernel setting as text, or undefined when this kernel has none. */
export type SysctlReader = (file: string) => string | undefined;

function readSysctl(file: string): string | undefined {
  try {
    return readFileSync(file, "utf8").trim();
  } catch (error) {
    noteSuppressedError("web-donsetch-ghost.readSysctl", error, "probe");
    return undefined;
  }
}

/**
 * Chromium's Linux sandbox needs unprivileged user namespaces. Ubuntu 23.10+
 * keeps them from unconfined programs through AppArmor, older Debian through
 * its own switch, others by a zero quota: Chromium then aborts at start with
 * "No usable sandbox". Read from the kernel, never from the distribution name.
 */
export function chromiumUsernsSandboxDenied(read: SysctlReader = readSysctl): boolean {
  return (
    read("/proc/sys/kernel/apparmor_restrict_unprivileged_userns") === "1" ||
    read("/proc/sys/kernel/unprivileged_userns_clone") === "0" ||
    read("/proc/sys/user/max_user_namespaces") === "0"
  );
}

/**
 * Switches donsetch has no pass-through for, so we launch through a wrapper.
 *
 * Credential store: Chromium encrypts its cookie DB with a key it fetches from
 * the login keychain (macOS) or keyring (Linux). Under the redirected HOME
 * above the login keychain is not found, and macOS answers with a blocking "No
 * keychain found to secure Chromium" dialog on every ghost fetch; on Linux the
 * keyring asks to be unlocked. Playwright passes the same switch for every
 * browser it launches.
 *
 * Invisible on macOS: donsetch runs headful there and relies on
 * `--window-position=-32000,-32000`, but the window server pulls that window
 * back onto the screen, and a headful Chromium is a foreground app: one Dock
 * tile and one focus steal per ghost fetch. Headless keeps the same Metal
 * WebGL, client hints and plugins. Its default 800×600 screen would give it
 * away, so the remaining switches describe a maximized window under a menu bar.
 * They follow donsetch's arguments because the last occurrence of a switch wins.
 * Linux needs none of that: donsetch renders on its own Xvfb display, or
 * headless where Xvfb is not installed.
 *
 * Even headless, every Chromium start on macOS checks in as a foreground app
 * for a few hundred milliseconds, which flashes a Dock tile. donsetch starts
 * one `--version` probe before each browser escalation (nothing on disk
 * remembers the answer), several at once under parallel fetches, so the
 * wrapper answers the probe itself from the bundle's Info.plist.
 */
const GHOST_CHROME_SWITCHES: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: [
    "--use-mock-keychain",
    "--headless=new",
    "--screen-info={1920x1080 workAreaTop=25}",
    "--window-position=0,25",
    "--window-size=1920,1055"
  ],
  linux: ["--password-store=basic"]
};

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function plistString(plist: string, key: "CFBundleName" | "CFBundleShortVersionString") {
  return new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`).exec(plist)?.[1];
}

/**
 * What `chromePath --version` prints (`<CFBundleName> <version> `, trailing
 * space included), read from the enclosing `.app`'s XML Info.plist. Undefined
 * when the binary sits in no such bundle — the probe then runs the browser.
 */
export function chromeVersionLine(chromePath: string): string | undefined {
  const contents = path.dirname(path.dirname(chromePath));
  if (path.basename(contents) !== "Contents") return undefined;
  try {
    const plist = readFileSync(path.join(contents, "Info.plist"), "utf8");
    const name = plistString(plist, "CFBundleName");
    const version = plistString(plist, "CFBundleShortVersionString");
    return name && version ? `${name} ${version} ` : undefined;
  } catch (error) {
    noteSuppressedError("web-donsetch-ghost.chromeVersionLine", error, "probe");
    return undefined;
  }
}

function versionProbeAnswer(versionLine: string | undefined): string {
  if (!versionLine) return "";
  return (
    'for arg in "$@"; do\n' +
    `  if [ "$arg" = --version ]; then printf '%s\\n' ${shellSingleQuote(versionLine)}; exit 0; fi\n` +
    "done\n"
  );
}

/**
 * Write (once, rewritten only when the target changes) an executable wrapper
 * under the donsetch HOME that execs `chromePath` with the ghost switches.
 * Returns the wrapper path, or null where no switch applies or the write
 * fails — the caller then pins the plain binary (fail open).
 */
export function ensureGhostChromeLauncher(
  home: string,
  chromePath: string,
  platform: NodeJS.Platform = process.platform
): string | null {
  const switches = GHOST_CHROME_SWITCHES[platform];
  if (!switches) return null;
  try {
    const launcher = path.join(home, "bin", "mokun-ghost-chrome");
    const probe = platform === "darwin" ? versionProbeAnswer(chromeVersionLine(chromePath)) : "";
    const script = `#!/bin/sh\n${probe}exec ${shellSingleQuote(chromePath)} "$@" ${switches.map(shellSingleQuote).join(" ")}\n`;
    const current = existsSync(launcher) ? readFileSync(launcher, "utf8") : "";
    if (current !== script) {
      mkdirSync(path.dirname(launcher), { recursive: true });
      writeFileSync(launcher, script, { mode: 0o755 });
    }
    chmodSync(launcher, 0o755);
    return launcher;
  } catch (error) {
    noteSuppressedError("web-donsetch-ghost.ensureGhostChromeLauncher", error, "best-effort");

    return null;
  }
}

/**
 * Chrome user-data-dirs are bound to the binary that last wrote them. Pinning
 * Playwright's Chrome for Testing against a ghost-profile created by the
 * user's Chrome 152 (or any other build) fails closed inside Chromium.
 * Stamp the pinned path and rotate the profile only when the binary changes.
 */
export function alignDonsetchGhostProfileWithPinnedChrome(cache: string, chromePath: string): void {
  try {
    const stampPath = path.join(cache, ".mokun-donghost-chrome");
    const profile = path.join(cache, "ghost-profile");
    let previous = "";
    try {
      previous = readFileSync(stampPath, "utf8").trim();
    } catch (error) {
      // first pin
      noteSuppressedError(
        "web-donsetch-ghost.alignDonsetchGhostProfileWithPinnedChrome#1",
        error,
        "probe"
      );
    }
    if (previous === chromePath) return;
    if (existsSync(profile)) {
      const backup = path.join(cache, "ghost-profile.prev");
      rmSync(backup, { recursive: true, force: true });
      renameSync(profile, backup);
    }
    mkdirSync(cache, { recursive: true });
    writeFileSync(stampPath, chromePath);
  } catch (error) {
    // fail open — fetch still falls through if ghost launch fails
    noteSuppressedError("web-donsetch-ghost.alignDonsetchGhostProfileWithPinnedChrome#2", error);
  }
}

/**
 * Give donsetch Mokun's own Chromium. Its own lookup prefers the user's
 * installed Chrome (`/Applications/Google Chrome.app`, Program Files, the
 * distribution's package), which raises an App Management notice on macOS and
 * would run the user's browser; the Playwright Chromium the app ships or
 * downloaded is pinned instead. An explicit DONGHOST_CHROME still wins.
 */
export function pinGhostChrome(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
  usernsDenied: () => boolean = chromiumUsernsSandboxDenied
): void {
  if (!env.DONGHOST_CHROME?.trim()) {
    const chrome = resolvePlaywrightChromiumExecutable();
    if (chrome) env.DONGHOST_CHROME = chrome;
  }
  // donsetch's own switch: `--no-sandbox --disable-setuid-sandbox`, as Playwright
  // launches Chromium. Only where the kernel leaves Chromium no sandbox to use.
  if (platform === "linux" && usernsDenied()) env.DONGHOST_NO_SANDBOX = "1";
  const pinnedChrome = env.DONGHOST_CHROME?.trim();
  const home = env.HOME?.trim();
  if (!pinnedChrome || !home) return;
  const cache = donsetchCacheDir(env, platform);
  if (cache) alignDonsetchGhostProfileWithPinnedChrome(cache, pinnedChrome);
  const launcher = ensureGhostChromeLauncher(home, pinnedChrome, platform);
  if (launcher) env.DONGHOST_CHROME = launcher;
}
