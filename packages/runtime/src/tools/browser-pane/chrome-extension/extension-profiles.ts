/**
 * Which browser profile of this computer has the Mokun extension: the
 * Chromium-family profiles come from the cookie-import discovery
 * (`cookie-import/browser-cookie-sources.ts`), and each one is checked for a
 * trusted extension id the way Playwright's extension helper does — the unpacked
 * store folder, or an enabled record in `Preferences` / `Secure Preferences`.
 */

import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import {
  discoverBrowserCookieSources,
  type BrowserCookieSourceEnv
} from "../cookie-import/browser-cookie-sources.js";

/** The id of unpacked builds, fixed by the public key in the extension's manifest. */
export const MOKUN_DEV_EXTENSION_ID = "lhmpdiblijjdmcmpeeomjcggaflihpap";

/** The id the Chrome Web Store assigned to the listed extension. */
export const MOKUN_STORE_EXTENSION_ID = "khnpkbmlkeehkgmfbpclkmdommbjkpnn";

/** Ids whose connect page and extension socket Mokun trusts. */
export const TRUSTED_EXTENSION_IDS: readonly string[] = [
  MOKUN_STORE_EXTENSION_ID,
  MOKUN_DEV_EXTENSION_ID
].filter((id) => id !== "");

export interface ExtensionProfile {
  /** Stable key of the profile: `<browser>:<profile folder>`. */
  id: string;
  browser: string;
  browserName: string;
  profileName: string;
  userDataDir: string;
  profileDir: string;
  extensionId: string;
  /** The browser's executable; undefined when it was not found at a standard place. */
  executablePath: string | undefined;
}

/** Where each Chromium-family browser keeps its executable, below an application folder. */
const EXECUTABLES: Record<string, { darwin: string; linux: string[]; win32: string }> = {
  chrome: {
    darwin: "Google Chrome.app/Contents/MacOS/Google Chrome",
    linux: ["google-chrome", "google-chrome-stable"],
    win32: "Google\\Chrome\\Application\\chrome.exe"
  },
  edge: {
    darwin: "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    linux: ["microsoft-edge", "microsoft-edge-stable"],
    win32: "Microsoft\\Edge\\Application\\msedge.exe"
  },
  brave: {
    darwin: "Brave Browser.app/Contents/MacOS/Brave Browser",
    linux: ["brave-browser", "brave"],
    win32: "BraveSoftware\\Brave-Browser\\Application\\brave.exe"
  },
  vivaldi: {
    darwin: "Vivaldi.app/Contents/MacOS/Vivaldi",
    linux: ["vivaldi", "vivaldi-stable"],
    win32: "Vivaldi\\Application\\vivaldi.exe"
  },
  arc: { darwin: "Arc.app/Contents/MacOS/Arc", linux: [], win32: "" },
  chromium: {
    darwin: "Chromium.app/Contents/MacOS/Chromium",
    linux: ["chromium", "chromium-browser"],
    win32: "Chromium\\Application\\chrome.exe"
  }
};

/** The executable of a discovered browser, or undefined when it is not at a standard place. */
export function browserExecutable(
  browser: string,
  env: BrowserCookieSourceEnv = {}
): string | undefined {
  const entry = EXECUTABLES[browser];
  if (!entry) return undefined;
  const platform = env.platform ?? process.platform;
  const home = env.homeDir ?? os.homedir();
  const vars = env.env ?? process.env;
  let candidates: string[] = [];
  if (platform === "darwin") {
    const dirs = env.applicationDirs ?? ["/Applications", path.join(home, "Applications")];
    candidates = dirs.map((dir) => path.join(dir, entry.darwin));
  } else if (platform === "win32" && entry.win32) {
    const roots = [vars.PROGRAMFILES, vars["PROGRAMFILES(X86)"], vars.LOCALAPPDATA].filter(
      (root): root is string => typeof root === "string" && root !== ""
    );
    candidates = roots.map((root) => path.join(root, entry.win32));
  } else if (platform === "linux") {
    const dirs = (vars.PATH ?? "").split(path.delimiter).filter(Boolean);
    candidates = dirs.flatMap((dir) => entry.linux.map((name) => path.join(dir, name)));
  }
  return candidates.find((candidate) => existsSync(candidate));
}

async function readPreferences(file: string): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(file, "utf-8"));
    return isRecord(parsed) ? parsed : undefined;
  } catch (error) {
    noteSuppressedError("extension-profiles.preferences", error, "probe");
    return undefined;
  }
}

/** A populated settings record (an uninstall leaves an empty one) that is not switched off. */
function isEnabledRecord(record: unknown): boolean {
  if (!isRecord(record) || Object.keys(record).length === 0) return false;
  if (record.state === 0) return false;
  const reasons = record.disable_reasons;
  return !(Array.isArray(reasons)
    ? reasons.length > 0
    : typeof reasons === "number" && reasons > 0);
}

async function isDirectory(folder: string): Promise<boolean> {
  try {
    return (await fs.stat(folder)).isDirectory();
  } catch (error) {
    noteSuppressedError("extension-profiles.extensions-folder", error, "probe");
    return false;
  }
}

/** The first of `ids` that this profile folder has installed and enabled. */
export async function installedExtensionId(
  profilePath: string,
  ids: readonly string[]
): Promise<string | undefined> {
  const preferences = await Promise.all(
    ["Preferences", "Secure Preferences"].map((name) =>
      readPreferences(path.join(profilePath, name))
    )
  );
  for (const id of ids) {
    const records = preferences.map((prefs) => {
      const extensions = isRecord(prefs?.extensions) ? prefs.extensions : undefined;
      const settings = isRecord(extensions?.settings) ? extensions.settings : undefined;
      return settings?.[id];
    });
    if (records.some(isEnabledRecord)) return id;
    // A store install unpacks into <profile>/Extensions/<id>; it counts when the preferences hold no record at all.
    if (!records.some(isRecord) && (await isDirectory(path.join(profilePath, "Extensions", id)))) {
      return id;
    }
  }
  return undefined;
}

/** Every Chromium-family profile of this computer with the Mokun extension, most recently used first. */
export async function findExtensionProfiles(
  env: BrowserCookieSourceEnv = {}
): Promise<ExtensionProfile[]> {
  const ids = TRUSTED_EXTENSION_IDS;
  const sources = discoverBrowserCookieSources(env).filter(
    (source) =>
      source.engine === "chromium" && !source.protected && source.userDataDir && source.profileDir
  );
  const found = await Promise.all(
    sources.map(async (source): Promise<ExtensionProfile | undefined> => {
      const { userDataDir, profileDir } = source;
      if (!userDataDir || !profileDir) return undefined;
      const extensionId = await installedExtensionId(path.join(userDataDir, profileDir), ids);
      if (!extensionId) return undefined;
      return {
        id: source.id,
        browser: source.browser,
        browserName: source.browserName,
        profileName: source.profileName,
        userDataDir,
        profileDir,
        extensionId,
        executablePath: browserExecutable(source.browser, env)
      };
    })
  );
  return found.filter((profile): profile is ExtensionProfile => profile !== undefined);
}
