/**
 * The browsers on this computer whose cookies the pane can import: every
 * Chromium-family profile (from its `Local State`), every Firefox profile
 * (`firefox-profiles.ts`) and, on macOS, Safari. Only paths are read here —
 * the cookie store itself is opened when the user picks a source. A browser
 * whose data the OS withholds is still offered, as one `protected` source
 * (`browser-cookie-access.ts`).
 */

import { statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { appInstalled, probePath, readTextFile, type PathProbe } from "./browser-cookie-access.js";
import type {
  BrowserCookieEngine,
  BrowserCookieSource,
  BrowserCookieSourceSummary,
  ChromiumSafeStorage
} from "./browser-cookie-types.js";
import { scanFirefoxRoot } from "./firefox-profiles.js";

interface ChromiumBrowser {
  browser: string;
  browserName: string;
  bundleId?: string;
  /** App bundle in an applications folder (macOS). */
  appName: string;
  /** "User Data" root below the platform's app-data directory. */
  darwin?: string[];
  linux?: string[];
  win32?: string[];
  safeStorage: ChromiumSafeStorage;
}

/** Chromium-family browsers and where each keeps its profiles. */
const CHROMIUM_BROWSERS: readonly ChromiumBrowser[] = [
  {
    browser: "chrome",
    appName: "Google Chrome.app",
    browserName: "Google Chrome",
    bundleId: "com.google.Chrome",
    darwin: ["Google", "Chrome"],
    linux: ["google-chrome"],
    win32: ["Google", "Chrome", "User Data"],
    safeStorage: { keychainService: "Chrome Safe Storage", linuxApplication: "chrome" }
  },
  {
    browser: "arc",
    appName: "Arc.app",
    browserName: "Arc",
    bundleId: "company.thebrowser.Browser",
    darwin: ["Arc", "User Data"],
    safeStorage: { keychainService: "Arc Safe Storage", linuxApplication: "arc" }
  },
  {
    browser: "brave",
    appName: "Brave Browser.app",
    browserName: "Brave",
    bundleId: "com.brave.Browser",
    darwin: ["BraveSoftware", "Brave-Browser"],
    linux: ["BraveSoftware", "Brave-Browser"],
    win32: ["BraveSoftware", "Brave-Browser", "User Data"],
    safeStorage: { keychainService: "Brave Safe Storage", linuxApplication: "brave" }
  },
  {
    browser: "edge",
    appName: "Microsoft Edge.app",
    browserName: "Microsoft Edge",
    bundleId: "com.microsoft.edgemac",
    darwin: ["Microsoft Edge"],
    linux: ["microsoft-edge"],
    win32: ["Microsoft", "Edge", "User Data"],
    safeStorage: { keychainService: "Microsoft Edge Safe Storage", linuxApplication: "chromium" }
  },
  {
    browser: "vivaldi",
    appName: "Vivaldi.app",
    browserName: "Vivaldi",
    bundleId: "com.vivaldi.Vivaldi",
    darwin: ["Vivaldi"],
    linux: ["vivaldi"],
    win32: ["Vivaldi", "User Data"],
    safeStorage: { keychainService: "Vivaldi Safe Storage", linuxApplication: "vivaldi" }
  },
  {
    browser: "chromium",
    appName: "Chromium.app",
    browserName: "Chromium",
    bundleId: "org.chromium.Chromium",
    darwin: ["Chromium"],
    linux: ["chromium"],
    win32: ["Chromium", "User Data"],
    safeStorage: { keychainService: "Chromium Safe Storage", linuxApplication: "chromium" }
  }
];

export interface BrowserCookieSourceEnv {
  platform?: NodeJS.Platform;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
  /** macOS folders searched for app bundles; defaults to the system and the user's. */
  applicationDirs?: string[];
}

interface DiscoveryContext {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
  applicationDirs: readonly string[];
}

function mtimeMs(filePath: string): number | null {
  try {
    return statSync(filePath).mtimeMs;
  } catch (error) {
    noteSuppressedError("browser-cookie-sources.stat", error, "probe");
    return null;
  }
}

/** Last write of a cookie store, a live browser's newest cookies sitting in its `-wal`; null when absent. */
function storeMtimeMs(cookiesPath: string): number | null {
  const main = mtimeMs(cookiesPath);
  if (main === null) return null;
  return Math.max(main, mtimeMs(`${cookiesPath}-wal`) ?? 0);
}

/** The platform's directory that holds per-application data of this user. */
function appDataRoot(platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv): string {
  if (platform === "darwin") return path.join(home, "Library", "Application Support");
  if (platform === "win32") return env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
  return env.XDG_CONFIG_HOME ?? path.join(home, ".config");
}

/**
 * Whether a data folder the OS withholds belongs to an installed browser:
 * a folder that exists is proof enough, one the OS will not even confirm
 * needs the app bundle (macOS) — elsewhere the refusal itself counts.
 */
function installed(
  probe: PathProbe,
  appName: string | undefined,
  context: DiscoveryContext
): boolean {
  if (probe === "present") return true;
  if (probe === "missing") return false;
  return context.platform !== "darwin" || !appName
    ? true
    : appInstalled(appName, context.applicationDirs);
}

function protectedSource(
  browser: { browser: string; browserName: string; bundleId?: string },
  engine: BrowserCookieEngine,
  cookiesPath: string,
  platform: NodeJS.Platform
): BrowserCookieSource {
  return {
    id: `${browser.browser}:protected`,
    browser: browser.browser,
    browserName: browser.browserName,
    profileName: "",
    engine,
    ...(platform === "darwin" && browser.bundleId ? { bundleId: browser.bundleId } : {}),
    cookiesPath,
    lastUsedMs: 0,
    protected: true
  };
}

/** `profile.info_cache` of `Local State`: directory → display name; `denied` when unreadable. */
function chromiumProfiles(userDataDir: string): {
  profiles: Array<{ dir: string; name: string }>;
  denied: boolean;
} {
  const read = readTextFile(path.join(userDataDir, "Local State"));
  const fallback = [{ dir: "Default", name: "" }];
  if (read.kind !== "text") return { profiles: fallback, denied: read.kind === "denied" };
  let state: unknown = null;
  try {
    state = JSON.parse(read.text) as unknown;
  } catch (error) {
    noteSuppressedError("browser-cookie-sources.json", error, "probe");
  }
  const cache = isRecord(state) && isRecord(state.profile) ? state.profile.info_cache : undefined;
  if (!isRecord(cache)) return { profiles: fallback, denied: false };
  return {
    profiles: Object.entries(cache).map(([dir, info]) => ({
      dir,
      name: isRecord(info) && typeof info.name === "string" ? info.name : ""
    })),
    denied: false
  };
}

function chromiumBrowserSources(
  entry: ChromiumBrowser,
  userDataDir: string,
  platform: NodeJS.Platform
): { sources: BrowserCookieSource[]; denied: boolean } {
  const listed = chromiumProfiles(userDataDir);
  let denied = listed.denied;
  const sources: BrowserCookieSource[] = [];
  for (const profile of listed.profiles) {
    // Newer Chromium keeps the store under Network/, older builds beside the profile.
    const probes = [
      path.join(userDataDir, profile.dir, "Network", "Cookies"),
      path.join(userDataDir, profile.dir, "Cookies")
    ].map((candidate) => ({ candidate, probe: probePath(candidate) }));
    const cookiesPath = probes.find(({ probe }) => probe === "present")?.candidate;
    if (!cookiesPath) {
      denied ||= probes.some(({ probe }) => probe === "denied");
      continue;
    }
    sources.push({
      id: `${entry.browser}:${profile.dir}`,
      browser: entry.browser,
      browserName: entry.browserName,
      profileName: profile.name,
      engine: "chromium",
      ...(platform === "darwin" && entry.bundleId ? { bundleId: entry.bundleId } : {}),
      cookiesPath,
      userDataDir,
      profileDir: profile.dir,
      safeStorage: entry.safeStorage,
      lastUsedMs: storeMtimeMs(cookiesPath) ?? 0
    });
  }
  return { sources, denied };
}

function chromiumSources(context: DiscoveryContext): BrowserCookieSource[] {
  const { platform } = context;
  const root = appDataRoot(platform, context.home, context.env);
  const sources: BrowserCookieSource[] = [];
  for (const entry of CHROMIUM_BROWSERS) {
    const parts =
      platform === "darwin" ? entry.darwin : platform === "win32" ? entry.win32 : entry.linux;
    if (!parts) continue;
    const userDataDir = path.join(root, ...parts);
    const probe = probePath(userDataDir);
    if (probe === "missing") continue;
    const found = chromiumBrowserSources(entry, userDataDir, platform);
    sources.push(...found.sources);
    if (
      found.sources.length === 0 &&
      (probe === "denied" || found.denied) &&
      installed(probe, entry.appName, context)
    ) {
      sources.push(protectedSource(entry, "chromium", userDataDir, platform));
    }
  }
  return sources;
}

function firefoxRoots(platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv): string[] {
  if (platform === "darwin") return [path.join(home, "Library", "Application Support", "Firefox")];
  if (platform === "win32") {
    return [path.join(env.APPDATA ?? path.join(home, "AppData", "Roaming"), "Mozilla", "Firefox")];
  }
  return [
    path.join(home, ".mozilla", "firefox"),
    path.join(env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "mozilla", "firefox"),
    path.join(home, "snap", "firefox", "common", ".mozilla", "firefox"),
    path.join(home, ".var", "app", "org.mozilla.firefox", ".mozilla", "firefox")
  ];
}

const FIREFOX = { browser: "firefox", browserName: "Firefox", bundleId: "org.mozilla.firefox" };

function firefoxSources(context: DiscoveryContext): BrowserCookieSource[] {
  const { platform } = context;
  const sources = new Map<string, BrowserCookieSource>();
  let withheld: string | null = null;
  for (const root of firefoxRoots(platform, context.home, context.env)) {
    const scan = scanFirefoxRoot(root);
    if (scan.state === "denied") {
      if (installed(probePath(root), "Firefox.app", context)) withheld ??= root;
      continue;
    }
    if (scan.state === "absent") continue;
    for (const profile of scan.profiles) {
      const cookiesPath = path.join(profile.dir, "cookies.sqlite");
      const used = storeMtimeMs(cookiesPath);
      if (used === null || sources.has(cookiesPath)) continue;
      sources.set(cookiesPath, {
        id: `firefox:${profile.id}`,
        browser: FIREFOX.browser,
        browserName: FIREFOX.browserName,
        profileName: profile.name,
        engine: "firefox",
        ...(platform === "darwin" ? { bundleId: FIREFOX.bundleId } : {}),
        cookiesPath,
        lastUsedMs: used,
        isDefault: profile.isDefault
      });
    }
  }
  if (sources.size === 0 && withheld) {
    return [protectedSource(FIREFOX, "firefox", withheld, platform)];
  }
  return [...sources.values()];
}

/**
 * Safari's store sits behind the Full Disk Access privacy gate: the source is
 * offered whenever Safari is installed, and a denied read says what to grant.
 */
function safariSources(context: DiscoveryContext): BrowserCookieSource[] {
  if (context.platform !== "darwin" || !appInstalled("Safari.app", context.applicationDirs)) {
    return [];
  }
  const candidates = [
    path.join(
      context.home,
      "Library",
      "Containers",
      "com.apple.Safari",
      "Data",
      "Library",
      "Cookies",
      "Cookies.binarycookies"
    ),
    path.join(context.home, "Library", "Cookies", "Cookies.binarycookies")
  ];
  const readable = candidates.find((candidate) => mtimeMs(candidate) !== null);
  return [
    {
      id: "safari:default",
      browser: "safari",
      browserName: "Safari",
      profileName: "",
      engine: "safari",
      bundleId: "com.apple.Safari",
      cookiesPath: readable ?? candidates[0]!,
      lastUsedMs: readable ? (mtimeMs(readable) ?? 0) : 0
    }
  ];
}

/** Most recent first, but a browser's own default profile ahead of its other profiles. */
function defaultsFirst(recent: BrowserCookieSource[]): BrowserCookieSource[] {
  const ordered = [...recent];
  for (const source of [...recent].reverse()) {
    if (!source.isDefault) continue;
    const first = ordered.findIndex((candidate) => candidate.browser === source.browser);
    const at = ordered.indexOf(source);
    if (at > first) {
      ordered.splice(at, 1);
      ordered.splice(first, 0, source);
    }
  }
  return ordered;
}

/** Every importable profile, most recently used first. */
export function discoverBrowserCookieSources(
  input: BrowserCookieSourceEnv = {}
): BrowserCookieSource[] {
  const home = input.homeDir ?? os.homedir();
  const context: DiscoveryContext = {
    platform: input.platform ?? process.platform,
    home,
    env: input.env ?? process.env,
    applicationDirs: input.applicationDirs ?? ["/Applications", path.join(home, "Applications")]
  };
  return defaultsFirst(
    [...chromiumSources(context), ...firefoxSources(context), ...safariSources(context)].sort(
      (a, b) => b.lastUsedMs - a.lastUsedMs
    )
  );
}

export function summarizeBrowserCookieSource(
  source: BrowserCookieSource
): BrowserCookieSourceSummary {
  return {
    id: source.id,
    browser: source.browser,
    browserName: source.browserName,
    profileName: source.profileName,
    ...(source.bundleId ? { bundleId: source.bundleId } : {})
  };
}
