/**
 * The user's own folders are closed to the shell: what lies in the home folder
 * or on a mounted disk outside the project is read only after the user opened
 * it. Open without a question are the project (its repository included), every
 * folder attached to the chat or remembered with "always", and what the
 * toolchains need. Hidden entries and `~/Library/Application Support` are
 * `home-read-confinement.ts`; system folders stay readable.
 *
 * Two halves, like a refused read (`closed-reads.ts`): the profile closes the
 * folders below the process, and a command that names a closed path is asked
 * about before it runs.
 */

import { existsSync, readdirSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { escapeRegExp } from "../utils/literal-string.js";
import { isPathInsideRoot } from "../utils/path-inside-root.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { canonicalizeSandboxPath, resolveSandboxTempPaths } from "./cache-paths.js";
import { commandPaths } from "./command-path-segments.js";
import { commandPlainlyWrites } from "./command-write-targets.js";
import { linkedWorktreeCommonDir } from "./git-protected-paths.js";
import { CLIMBED_PROJECT_ENTRIES, homeReadableRoots } from "./home-read-confinement.js";
import type { ReadClosure, ShellSandboxProfileInput } from "./types.js";

/** Children of `~/Library` that hold the user's synced documents (macOS). */
const LIBRARY_DOCUMENT_FOLDERS = ["CloudStorage", "Mobile Documents"] as const;

/** Where other disks are mounted. */
const MOUNT_ROOTS: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: ["/Volumes"],
  linux: ["/media", "/mnt", "/run/media"]
};

/** A home entry that links to one of these is the system's, not the user's. */
const SHARED_ROOTS = [
  "/Applications",
  "/Library",
  "/System",
  "/bin",
  "/etc",
  "/opt",
  "/usr",
  "/var"
];

/** Folders a search for the enclosing repository climbs. @provenance cap */
const REPOSITORY_CLIMB_MAX = 12;

export interface UserFolderPlace {
  homeDir?: string;
  platform?: NodeJS.Platform;
  list?: (dir: string) => string[];
}

type OpenedBy = Pick<
  ShellSandboxProfileInput,
  "workspaceRoot" | "extraWritablePaths" | "extraReadOnlyPaths" | "openedReads" | "pathEnv"
>;

function listDirectory(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch (error) {
    noteSuppressedError("user-folder-reads.list", error, "probe");
    return [];
  }
}

/** The repository a project folder lies in, below the home folder: git and monorepo tools read its root. */
function enclosingRepository(folder: string, homeDir: string): string | undefined {
  let at = folder;
  for (let step = 0; step < REPOSITORY_CLIMB_MAX; step++) {
    if (at === homeDir || !isPathInsideRoot(homeDir, at)) return undefined;
    if (existsSync(path.join(at, ".git"))) return at;
    at = path.dirname(at);
  }
  return undefined;
}

/** The main checkout of a linked worktree: links such as `node_modules` lead there. */
function mainCheckout(workspaceRoot: string): string | undefined {
  const common = linkedWorktreeCommonDir(workspaceRoot);
  return common && path.basename(common) === ".git" ? path.dirname(common) : undefined;
}

/** A `PATH` directory, and the installation around it when it is one (`bin` beside `lib`). */
function installationsOnPath(pathEnv: string | undefined): string[] {
  return (pathEnv ?? process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((entry) => path.isAbsolute(entry))
    .flatMap((dir) => {
      const prefix = path.dirname(dir);
      const installed = path.basename(dir) === "bin" && existsSync(path.join(prefix, "lib"));
      return installed ? [dir, prefix] : [dir];
    });
}

/** The folders of the user that exist now, where each really is. */
function userFolders(home: string, platform: NodeJS.Platform, list: (dir: string) => string[]) {
  const library = platform === "darwin" ? "Library" : undefined;
  const entries = list(home)
    .filter((name) => !name.startsWith(".") && name !== library)
    .map((name) => path.join(home, name));
  const synced = library
    ? LIBRARY_DOCUMENT_FOLDERS.map((name) => path.join(home, library, name))
    : [];
  return [...entries, ...synced, ...(MOUNT_ROOTS[platform] ?? [])]
    .map(canonicalizeSandboxPath)
    .filter(
      (target) =>
        !SHARED_ROOTS.some((root) => isPathInsideRoot(root, target)) &&
        !isPathInsideRoot(target, home)
    );
}

/** The user's folders a profile closes, and the roots inside them it opens again. */
export function userFolderReadRules(input: OpenedBy, place: UserFolderPlace = {}): ReadClosure {
  const platform = place.platform ?? process.platform;
  if (platform !== "darwin" && platform !== "linux") return { closed: [], open: [] };
  const home = canonicalizeSandboxPath(place.homeDir ?? os.homedir());
  const workspace = canonicalizeSandboxPath(input.workspaceRoot);
  const checkout = mainCheckout(workspace);
  const open = [
    workspace,
    enclosingRepository(workspace, home),
    checkout,
    ...resolveSandboxTempPaths(),
    ...(input.extraWritablePaths ?? []),
    ...(input.extraReadOnlyPaths ?? []),
    ...(input.openedReads ?? []),
    ...installationsOnPath(input.pathEnv),
    ...homeReadableRoots({
      homeDir: home,
      platform,
      ...(input.pathEnv ? { pathEnv: input.pathEnv } : {})
    })
  ]
    .filter((root): root is string => Boolean(root))
    .map(canonicalizeSandboxPath)
    // Opening the whole home folder is what a project there does, never a tool on `PATH`.
    .filter((root) => root === workspace || !isPathInsideRoot(root, home));
  const closed = [...new Set(userFolders(home, platform, place.list ?? listDirectory))].filter(
    (target) => !open.some((root) => isPathInsideRoot(root, target))
  );
  const reopened = [...new Set(open)].filter((root) =>
    closed.some((dir) => isPathInsideRoot(dir, root))
  );
  const listed = foldersOnTheWay(closed, reopened);
  const climbed = listed
    .flatMap((dir) => CLIMBED_PROJECT_ENTRIES.map((name) => path.join(dir, name)))
    .filter((target) => existsSync(target))
    .map(canonicalizeSandboxPath)
    .filter((target) => !reopened.some((root) => isPathInsideRoot(root, target)));
  return { closed, open: [...new Set([...reopened, ...climbed])], listed };
}

/**
 * The closed folders above the opened roots. A bundler or script runner lists every folder above the
 * project on its way up and gives up at one it cannot list (bun refuses to start), so their entry
 * names stay readable; of what the entries hold only `CLIMBED_PROJECT_ENTRIES` is.
 */
function foldersOnTheWay(closed: readonly string[], open: readonly string[]): string[] {
  const way = new Set<string>();
  for (const root of open) {
    let at = path.dirname(root);
    while (closed.some((dir) => isPathInsideRoot(dir, at))) {
      way.add(at);
      at = path.dirname(at);
    }
  }
  return [...way];
}

/** Whether `closure` keeps `target` (where it really is) from the shell. */
export function closureHides(closure: ReadClosure, target: string): boolean {
  const real = canonicalizeSandboxPath(target);
  return (
    closure.closed.some((dir) => isPathInsideRoot(dir, real)) &&
    !closure.open.some((root) => isPathInsideRoot(root, real))
  );
}

/** A failed read as programs word it: the denial on macOS, on Linux an entry that is not there. */
const UNREADABLE_LINE =
  /operation not permitted|permission denied|no such file or directory|\bE(?:PERM|ACCES|NOENT)\b/i;

/** The path a line spells from `at` on; quotes, a colon and the line's end close it. */
function spelledFrom(line: string, at: number): string {
  return (/^[^'"`:\n]+/.exec(line.slice(at))?.[0] ?? "").trimEnd();
}

/** The existing path of a closed folder that an output line says could not be read. */
export function unreadableUserPath(
  output: string,
  cwd: string | undefined,
  closure: ReadClosure | undefined
): string | undefined {
  if (!closure || closure.closed.length === 0) return undefined;
  for (const line of output.split(/\r?\n/)) {
    if (!UNREADABLE_LINE.test(line)) continue;
    const absolute = closure.closed
      .map((dir) => line.indexOf(dir))
      .filter((at) => at >= 0)
      .map((at) => spelledFrom(line, at));
    const relative = cwd
      ? line.split(/[\s'"`:()[\],]+/).flatMap((word) => (word ? [path.resolve(cwd, word)] : []))
      : [];
    const hidden = [...absolute, ...relative].find(
      (target) => existsSync(target) && closureHides(closure, target)
    );
    if (hidden) return hidden;
  }
  return undefined;
}

/** An escaped space inside a word, kept as one character while the line is split. */
const ESCAPED_SPACE = "\u0001";

/** The part of a spelled path before its first glob or variable. */
function literalPath(segments: readonly string[]): string {
  const end = segments.findIndex((segment) => /[*?[$]/.test(segment));
  const literal = end < 0 ? segments : segments.slice(0, end);
  return `/${literal.join("/").replaceAll(ESCAPED_SPACE, " ")}`;
}

/** Paths quoted inside a script the line carries (`python3 -c 'open("/home/…")'`), which is one word to the shell. */
function quotedPaths(command: string, closure: ReadClosure): string[] {
  const text = command.replace(/(["'`])~\//g, (_all, quote: string) => `${quote}${os.homedir()}/`);
  return closure.closed.flatMap((dir) =>
    [...text.matchAll(new RegExp(`(?<=["'\`])${escapeRegExp(dir)}`, "g"))].map((hit) =>
      spelledFrom(text, hit.index)
    )
  );
}

/**
 * What a yes has to open for `target`. A path that only a link leads to is
 * named where it really is, as the folder around it: a program reached that way
 * loads what lies beside it, for an installed package every package it needs.
 */
function readRootOf(target: string, closure: ReadClosure): string {
  const spelledInside =
    closure.closed.some((dir) => isPathInsideRoot(dir, target)) &&
    !closure.open.some((root) => isPathInsideRoot(root, target));
  if (spelledInside) return target;
  const real = canonicalizeSandboxPath(target);
  const segments = real.split(path.sep);
  const installed = segments.indexOf("node_modules");
  if (installed > 0) return segments.slice(0, installed + 1).join(path.sep);
  return statSync(real).isDirectory() ? real : path.dirname(real);
}

/**
 * The existing paths a command line spells out that `closure` hides, the
 * outermost ones; relative words are read from `startDirectory`.
 */
export function closedPathsNamedBy(
  command: string,
  closure: ReadClosure,
  startDirectory: string
): string[] {
  if (closure.closed.length === 0) return [];
  const words = commandPaths(command.replace(/\\ /g, ESCAPED_SPACE), startDirectory);
  const named = new Set([
    ...words.filter((word) => word.rooted).map((word) => literalPath(word.spelled)),
    ...quotedPaths(command, closure)
  ]);
  const hidden = [
    ...new Set(
      [...named]
        .filter((target) => existsSync(target) && closureHides(closure, target))
        .map((target) => readRootOf(target, closure))
    )
  ];
  return hidden.filter(
    (target) => !hidden.some((other) => other !== target && isPathInsideRoot(other, target))
  );
}

/** Whether a command line plainly changes a path that `closure` hides: opening it for reading would not let it run. */
export function changesClosedPath(
  command: string,
  closure: ReadClosure,
  startDirectory: string
): boolean {
  if (closure.closed.length === 0) return false;
  return commandPlainlyWrites(
    command.replace(/\\ /g, ESCAPED_SPACE),
    startDirectory,
    (word) => word.rooted && closureHides(closure, literalPath(word.spelled))
  );
}
