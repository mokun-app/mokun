/**
 * Which folders an agent may be pointed at unattended (a folder trigger, a
 * folder grant, a draft's file rule, a read-rule suggestion): the one predicate
 * behind every "is this folder too broad" question. A definition file anyone can
 * ship must not point an unattended run at everything.
 */

import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv } from "@mokun/core";

import { isSandboxSecretPath } from "../../tools/shell-sandbox/cache-paths.js";
import { canonicalPathKey } from "./agent-trust.js";

/** Subtrees no agent may watch or read on its own: the OS and the machine's own state. */
const SYSTEM_FOLDERS: readonly string[] = [
  "/bin",
  "/boot",
  "/dev",
  "/etc",
  "/lib",
  "/Library",
  "/proc",
  "/private/etc",
  "/private/var/db",
  "/sbin",
  "/sys",
  "/System",
  "/usr",
  "/var/db",
  "/var/log"
];

/** Folders that hold every user's data or temp space: the folder itself is too broad, a subfolder is fine. */
const BROAD_FOLDERS: readonly string[] = ["/Users", "/home", "/private", "/var", "/Volumes"];

/** Credential stores under the home folder, subtrees included. */
const HOME_SECRET_FOLDERS: readonly string[] = [
  ".ssh",
  ".aws",
  ".gnupg",
  ".azure",
  ".kube",
  ".docker",
  ".config/gcloud",
  ".config/gh",
  "Library/Keychains"
];

function windowsFolders(): { system: string[]; broad: string[] } {
  if (process.platform !== "win32") return { system: [], broad: [] };
  const drive = process.env.SystemDrive || "C:";
  return {
    system: [
      process.env.SystemRoot || `${drive}\\Windows`,
      process.env.ProgramFiles || `${drive}\\Program Files`,
      process.env["ProgramFiles(x86)"] || `${drive}\\Program Files (x86)`,
      process.env.ProgramData || `${drive}\\ProgramData`
    ],
    broad: [`${drive}\\Users`]
  };
}

const within = (child: string, parent: string) =>
  child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);

/** The home subtrees that hold app state rather than the user's own files. */
function appStateFolders(home: string): string[] {
  return [
    path.join(home, "Library"),
    ...(process.platform === "win32" ? [path.join(home, "AppData")] : [])
  ].map(canonicalPathKey);
}

/** Directories whose children are mounted volumes (macOS, Linux). */
const MOUNT_PARENTS: readonly string[] = ["/Volumes", "/mnt", "/media"];

/**
 * Whether `folder` lies on a mounted volume: below a volume under `/Volumes`,
 * `/mnt` or `/media` (a user-named level may sit between, as in
 * `/media/<user>/<label>`), or, on Windows, below the root of another drive.
 * The volume itself is not enough, the folder must be a subfolder of it.
 */
function onMountedVolume(folder: string): boolean {
  if (process.platform === "win32") {
    const { root } = path.parse(folder);
    const systemDrive = path.parse(path.resolve(process.env.SystemDrive || "C:", "\\")).root;
    return (
      root !== "" && canonicalPathKey(root) !== canonicalPathKey(systemDrive) && folder !== root
    );
  }
  return MOUNT_PARENTS.some((parent) => {
    const base = canonicalPathKey(parent);
    return (
      within(folder, base) && folder.slice(base.length).split(/[\\/]/u).filter(Boolean).length >= 2
    );
  });
}

/** What a refused folder path means, in the sentence a diagnostic carries. */
export const FOLDER_PROBLEM_TEXT = {
  not_absolute: "Use an absolute path or one starting with ~/.",
  too_broad:
    "That folder is too broad: pick a subfolder (not the home folder, a drive or a volume itself).",
  system_folder:
    "System folders and credential or app-state folders (~/.ssh, ~/Library, the Mokun settings) are off limits.",
  outside_home:
    "Folders must be inside the home folder or on a mounted volume (/Volumes, /mnt, /media or another drive).",
  hidden_folder:
    "Folders that start with a dot directly under the home folder (~/.config) are off limits."
} as const;

export type FolderPathProblem = keyof typeof FOLDER_PROBLEM_TEXT;

/**
 * Why a folder trigger's `path` may not be watched, or undefined when it may.
 * An allow-list: the folder (by canonical identity, so a symlink or another
 * spelling of the case does not pass) lies below the home folder or on a
 * mounted volume, is not a credential store or the Mokun config dir, not in
 * `~/Library` (`AppData` on Windows), and not directly under a dot folder of
 * the home folder (`~/.config`). Never the home folder, a drive or a volume
 * itself. The older deny lists still run first for the broad and system
 * folders. A definition file anyone can ship must not point an unattended run
 * at everything.
 */
export function folderPathProblem(
  raw: string,
  home: string = os.homedir(),
  configDir: string = getGlobalConfigDirFromEnv({ homeDir: home })
): FolderPathProblem | undefined {
  if (raw === "~") return "too_broad";
  if (!raw.startsWith("~/") && !path.isAbsolute(raw)) return "not_absolute";
  const resolved = path.resolve(raw.startsWith("~/") ? path.join(home, raw.slice(2)) : raw);
  if (raw.startsWith("~/") && !within(resolved, path.resolve(home))) return "too_broad";
  if (isSandboxSecretPath(resolved)) return "system_folder";
  const folder = canonicalPathKey(resolved);
  const windows = windowsFolders();
  const broad = [path.resolve(home), ...BROAD_FOLDERS, ...windows.broad].map(canonicalPathKey);
  if (folder === path.parse(folder).root || broad.includes(folder)) return "too_broad";
  const secrets = [
    ...HOME_SECRET_FOLDERS.map((rel) => path.join(home, ...rel.split("/"))),
    configDir
  ].map(canonicalPathKey);
  const system = [...SYSTEM_FOLDERS, ...windows.system].map(canonicalPathKey);
  if ([...secrets, ...system, ...appStateFolders(home)].some((dir) => within(folder, dir))) {
    return "system_folder";
  }
  const homeKey = canonicalPathKey(path.resolve(home));
  if (!within(folder, homeKey)) {
    if (onMountedVolume(folder)) return undefined;
    return MOUNT_PARENTS.some((parent) => within(folder, canonicalPathKey(parent)))
      ? "too_broad"
      : "outside_home";
  }
  const first = folder.slice(homeKey.length).split(/[\\/]/u).filter(Boolean)[0];
  return first?.startsWith(".") ? "hidden_folder" : undefined;
}

const expandTilde = (raw: string, home: string) =>
  raw.startsWith("~/") ? path.join(home, raw.slice(2)) : raw;

/**
 * {@link folderPathProblem} for a place a user or draft grants by rule (a file
 * grant, a read-rule suggestion). A rule may name a place outside the home folder
 * (a project on another path); everything the trigger check refuses as too broad,
 * secret or system state is refused here with the same verdict.
 */
export function ruleFolderProblem(
  folder: string,
  home: string = os.homedir()
): FolderPathProblem | undefined {
  const problem = folderPathProblem(folder, home);
  if (problem !== undefined && problem !== "outside_home") return problem;
  // Beyond the first level: `~/work/.config` is as hidden as `~/.config`.
  const below = path.relative(path.resolve(home), path.resolve(expandTilde(folder, home)));
  if (!below.startsWith("..") && below.split(path.sep).some((part) => part.startsWith("."))) {
    return "hidden_folder";
  }
  if (problem === undefined) return undefined;
  // A folder above the home folder holds it.
  const resolved = path.resolve(folder);
  return (path.resolve(home) + path.sep).startsWith(resolved + path.sep) ? "too_broad" : undefined;
}

/** A glob's literal leading folders, `[x]` classes read back as `x`: `//Users/me/[.]x/**` is `/Users/me/.x`. */
function literalFolderOfGlob(glob: string): { folder: string; segments: string[] } {
  const segments: string[] = [];
  for (const segment of glob.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (/[*?{[]/u.test(segment.replace(/\[.\]/gu, ""))) break;
    segments.push(segment.replace(/\[(.)\]/gu, "$1"));
  }
  const rooted = glob.startsWith("//") ? `/${segments.join("/")}` : segments.join("/");
  return { folder: rooted, segments };
}

const WINDOWS_ROOT_SEGMENT = /^(?:[A-Za-z]:|\\\\.*)$/u;

/**
 * Why a file rule's glob (`Read(~/Library/**)`, `Edit(//Users/me/Docs/**)`,
 * `Read(src/**)`) names too broad a place, or undefined when it is concrete.
 * A rule that opens with a wildcard, climbs with `..` or sits in a hidden
 * folder is too broad; a home or absolute rule is judged by {@link folderPathProblem}
 * like a folder trigger; a workspace-relative one is concrete.
 */
export function globFolderProblem(glob: string): FolderPathProblem | undefined {
  const { folder, segments } = literalFolderOfGlob(glob);
  if (segments.length === 0 || segments.some((s) => s === ".." || s.startsWith("."))) {
    return "too_broad";
  }
  // A drive (`C:`) or a share (`\\server`) is a root: a folder below it is needed, as below the POSIX root.
  if (WINDOWS_ROOT_SEGMENT.test(segments[0]!)) {
    if (segments.length < 3) return "too_broad";
    return process.platform === "win32" ? ruleFolderProblem(segments.join("/")) : undefined;
  }
  if (glob.startsWith("~/")) return ruleFolderProblem(`~/${segments.slice(1).join("/")}`);
  return glob.startsWith("//") ? ruleFolderProblem(folder) : undefined;
}
