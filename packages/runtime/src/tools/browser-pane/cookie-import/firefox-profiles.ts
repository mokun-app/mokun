/**
 * Where Firefox keeps its profiles and which of them is the default. Three
 * records name profiles and none is complete on its own: `profiles.ini`
 * (`[ProfileN]`, plus the `[Install…]` sections and `installs.ini` that point
 * at each installation's default), the Profile Groups stores of the newer
 * profile manager (`Profile Groups/*.sqlite`) and the profile folders
 * themselves — so all three are merged. Only paths and names are read; the
 * cookie store is opened when the user picks a profile.
 */

import { readdirSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { isAccessError, probePath, readTextFile } from "./browser-cookie-access.js";
import { text, withCopiedDatabase } from "./browser-cookie-store-file.js";

export interface FirefoxProfile {
  /** Stable id part: the path as `profiles.ini` writes it, else relative to the root. */
  id: string;
  dir: string;
  name: string;
  isDefault: boolean;
}

export type FirefoxRootScan =
  | { state: "absent" }
  /** The root exists but the OS withholds its contents. */
  | { state: "denied" }
  | { state: "ok"; profiles: FirefoxProfile[] };

interface IniProfile {
  name: string;
  path: string;
  relative: boolean;
  isDefault: boolean;
}

function iniSections(source: string): Array<{ name: string; keys: Record<string, string> }> {
  const sections: Array<{ name: string; keys: Record<string, string> }> = [];
  let current: { name: string; keys: Record<string, string> } | null = null;
  for (const raw of source.replace(/^\ufeff/, "").split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("[") && line.endsWith("]")) {
      current = { name: line.slice(1, -1), keys: {} };
      sections.push(current);
      continue;
    }
    const eq = line.indexOf("=");
    if (current && eq > 0) current.keys[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return sections;
}

/**
 * `[ProfileN]` sections and the profile each installation (`[Install…]` of
 * `profiles.ini`, `[<hash>]` of `installs.ini`) starts with.
 */
export function parseFirefoxProfilesIni(source: string): {
  profiles: IniProfile[];
  installDefaults: string[];
} {
  const profiles: IniProfile[] = [];
  const installDefaults: string[] = [];
  for (const section of iniSections(source)) {
    if (/^Profile\d+$/i.test(section.name)) {
      if (!section.keys.Path) continue;
      profiles.push({
        name: section.keys.Name ?? "",
        path: section.keys.Path,
        relative: section.keys.IsRelative !== "0",
        isDefault: section.keys.Default === "1"
      });
    } else if (section.keys.Default) {
      installDefaults.push(section.keys.Default);
    }
  }
  return { profiles, installDefaults };
}

/** Profiles of the Profile Groups stores; the stores' schema is read tolerantly. */
function groupedProfiles(root: string): Array<{ path: string; name: string }> {
  const groups = path.join(root, "Profile Groups");
  let files: string[];
  try {
    files = readdirSync(groups).filter((file) => file.endsWith(".sqlite"));
  } catch (error) {
    noteSuppressedError("firefox-profiles.groups", error, "probe");
    return [];
  }
  const found: Array<{ path: string; name: string }> = [];
  for (const file of files) {
    try {
      withCopiedDatabase(path.join(groups, file), "Firefox", (db) => {
        for (const row of db.prepare("SELECT path, name FROM Profiles").all()) {
          if (isRecord(row) && text(row.path))
            found.push({ path: text(row.path), name: text(row.name) });
        }
      });
    } catch (error) {
      noteSuppressedError("firefox-profiles.group-store", error, "probe");
    }
  }
  return found;
}

/** Folders below the root (Linux) and below `Profiles/` (macOS, Windows); null when denied. */
function profileFolders(root: string): string[] | null {
  const folders: string[] = [];
  for (const base of [root, path.join(root, "Profiles")]) {
    try {
      for (const entry of readdirSync(base, { withFileTypes: true })) {
        if (entry.isDirectory()) folders.push(path.join(base, entry.name));
      }
    } catch (error) {
      if (isAccessError(error)) return null;
      noteSuppressedError("firefox-profiles.folders", error, "probe");
    }
  }
  return folders;
}

/** A folder is `<random>.<name>`; the name part is all a user chose. */
function folderProfileName(dir: string): string {
  const base = path.basename(dir);
  const dot = base.indexOf(".");
  return dot >= 0 ? base.slice(dot + 1) : base;
}

function resolveWithin(root: string, relative: boolean, value: string): string {
  return relative && !path.isAbsolute(value) ? path.join(root, value) : value;
}

/** Every Firefox profile folder known under one root, the default of an installation flagged. */
export function scanFirefoxRoot(root: string): FirefoxRootScan {
  const rootProbe = probePath(root);
  if (rootProbe === "missing") return { state: "absent" };
  if (rootProbe === "denied") return { state: "denied" };
  const ini = readTextFile(path.join(root, "profiles.ini"));
  if (ini.kind === "denied") return { state: "denied" };
  const installs = readTextFile(path.join(root, "installs.ini"));
  const parsed = parseFirefoxProfilesIni(ini.kind === "text" ? ini.text : "");
  const defaults = new Set(
    [
      ...parsed.installDefaults,
      ...(installs.kind === "text" ? parseFirefoxProfilesIni(installs.text).installDefaults : [])
    ].map((value) => path.resolve(resolveWithin(root, true, value)))
  );
  const folders = profileFolders(root);
  if (folders === null) return { state: "denied" };

  const profiles = new Map<string, FirefoxProfile>();
  const add = (id: string, dir: string, name: string, flagged: boolean): void => {
    const key = path.resolve(dir);
    const known = profiles.get(key);
    if (known) {
      if (!known.name && name) known.name = name;
      return;
    }
    profiles.set(key, { id, dir, name, isDefault: flagged || defaults.has(key) });
  };
  for (const profile of parsed.profiles) {
    add(
      profile.path,
      resolveWithin(root, profile.relative, profile.path),
      profile.name,
      profile.isDefault
    );
  }
  for (const grouped of groupedProfiles(root)) {
    const dir = [
      grouped.path,
      path.join(root, grouped.path),
      path.join(root, "Profiles", grouped.path)
    ].find((candidate) => path.isAbsolute(candidate) && probePath(candidate) === "present");
    if (dir) add(path.relative(root, dir).split(path.sep).join("/"), dir, grouped.name, false);
  }
  for (const dir of folders) {
    add(path.relative(root, dir).split(path.sep).join("/"), dir, folderProfileName(dir), false);
  }
  return { state: "ok", profiles: [...profiles.values()] };
}
