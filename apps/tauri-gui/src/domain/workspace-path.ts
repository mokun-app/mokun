import { trimTrailing } from "./char-trim.js";

/**
 * Workspace-relative path algebra shared by the explorer and the editor tabs.
 * Paths are POSIX, relative, without leading/trailing slashes; `""` is the
 * workspace root. Pure string logic — the runtime re-validates containment on
 * every IPC call, so nothing here is authority.
 */

export function basename(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? path : path.slice(slash + 1);
}

/** Parent directory of `path` (`""` for top-level entries and the root). */
export function parentPath(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

export function joinPath(dir: string, name: string): string {
  return dir.length === 0 ? name : `${dir}/${name}`;
}

/** Every ancestor directory of `path`, outermost first (root excluded). */
export function ancestorsOf(path: string): string[] {
  const parts = path.split("/");
  const out: string[] = [];
  for (let index = 1; index < parts.length; index += 1) {
    out.push(parts.slice(0, index).join("/"));
  }
  return out;
}

/**
 * `absolute` as a path under the absolute folder `root` (either separator),
 * or null when it is the root itself, outside it, or climbs with `..`.
 */
export function relativeUnder(root: string, absolute: string): string | null {
  if (root.length === 0) return null;
  const base = trimTrailing(root.replace(/\\/g, "/"), "/");
  const full = absolute.replace(/\\/g, "/");
  if (!full.startsWith(`${base}/`)) return null;
  const rest = trimTrailing(full.slice(base.length + 1), "/");
  if (rest === "" || rest.split("/").some((part) => part === ".." || part === "")) return null;
  return rest;
}

/** True when `path` is `base` itself or lives underneath it. */
export function isSameOrDescendant(path: string, base: string): boolean {
  if (base.length === 0) return true;
  return path === base || path.startsWith(`${base}/`);
}

/**
 * Follows a rename/move of `from` → `to`: `path` itself or anything below it
 * is rewritten; unrelated paths come back unchanged.
 */
export function remapPath(path: string, from: string, to: string): string {
  if (path === from) return to;
  if (from.length > 0 && path.startsWith(`${from}/`)) return `${to}${path.slice(from.length)}`;
  return path;
}

/** Lower-cased extension without the dot (`""` for dotfiles / no extension). */
export function extensionOf(path: string): string {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** A Windows path (drive letter or UNC): its comparison ignores case. */
const WINDOWS_PATH = /^([a-z]:[\\/]|\\\\)/i;

/** A Windows verbatim prefix (`\\?\C:\…`, `\\?\UNC\server\…`): the same folder as without it. */
const VERBATIM_PREFIX = /^\\\\\?\\(UNC\\)?/i;

/**
 * A workspace path in one spelling: separators, trailing slashes, a Windows verbatim prefix and
 * (Windows) case aside.
 */
export function workspacePathKey(path: string): string {
  const plain = path.replace(VERBATIM_PREFIX, (_, unc: string | undefined) => (unc ? "\\\\" : ""));
  const slashed = plain.replace(/\\/g, "/").replace(/(?<=.)\/+$/, "");
  return WINDOWS_PATH.test(plain) ? slashed.toLowerCase() : slashed;
}

/** Whether two workspace paths name the same folder. */
export function isSamePath(first: string, second: string): boolean {
  return workspacePathKey(first) === workspacePathKey(second);
}
