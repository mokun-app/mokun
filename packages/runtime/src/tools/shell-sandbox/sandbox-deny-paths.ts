/** Host files a sandboxed shell may not read or defer execution through: tokens, credential stores, shell startup files. */

import os from "node:os";
import path from "node:path";

import {
  getCompanionTokenPath,
  getGlobalConfigDir,
  getRuntimeRunDir,
  getSecretBlobDir
} from "@mokun/core";

import { sharedHostDir } from "../../platform/shared-host.js";
import { credentialStorePaths } from "./credential-stores.js";
import { canonicalizeSandboxPath } from "./sandbox-canonical-path.js";

/**
 * Host files that hold secrets: the IPC auth tokens (`(allow file-read*)` is
 * broad, so without these a sandboxed shell could read the runtime token and
 * approve its own permission / consent prompts over IPC) and the user's
 * credential stores. Every adapter hides them: Seatbelt denies read+write,
 * bwrap overlays them with empty mounts, Windows denies reads.
 */
export interface SandboxSecretDenyPaths {
  /** Hidden recursively (runtime leases: `~/.mokun/run/*.json` carry `authToken`). */
  directories: string[];
  /** Hidden individually (stable companion token in the global config dir). */
  files: string[];
}

export interface SandboxSecretDenyInput {
  homeDir?: string;
  platform?: NodeJS.Platform;
  appData?: string;
  localAppData?: string;
}

/** What the sandbox decides a deferred-execution path from; every field defaults to this machine. */
export interface DeferredExecutionInput extends SandboxSecretDenyInput {
  /** `PATH` of the user's login shell (the runtime's own may be the launchd baseline). */
  pathEnv?: string;
  /** `ZDOTDIR`: where zsh reads its startup files when not the home folder. */
  zdotdir?: string;
}

/**
 * Files in the home folder that a shell family reads at login or interactive
 * start (zsh from `ZDOTDIR` when set), and git's own config. Listed per
 * contract of the tool, not per user: whichever shell the user switches to is
 * covered.
 */
const HOME_STARTUP_FILES = [
  ".zshenv",
  ".zprofile",
  ".zshrc",
  ".zlogin",
  ".zlogout",
  ".bash_profile",
  ".bash_login",
  ".bashrc",
  ".bash_logout",
  ".profile",
  ".kshrc",
  ".gitconfig",
  ".tmux.conf",
  ".vimrc",
  ".config/nvim",
  ".cargo/config.toml",
  ".gradle/init.gradle",
  ".gradle/init.d",
  ".m2/settings.xml",
  ".bundle/config"
] as const;

/** Per-platform places the OS or the desktop starts programs from at login. */
function loginStartLocations(
  homeDir: string,
  platform: NodeJS.Platform,
  appData: string | undefined
): string[] {
  const home = (...parts: string[]) => path.join(homeDir, ...parts);
  if (platform === "darwin") {
    return [home("Library", "LaunchAgents"), "/Library/LaunchAgents", "/Library/LaunchDaemons"];
  }
  if (platform === "win32") {
    const roaming = appData ?? home("AppData", "Roaming");
    return [path.join(roaming, "Microsoft", "Windows", "Start Menu", "Programs", "Startup")];
  }
  return [
    home(".config", "autostart"),
    home(".config", "autostart-scripts"),
    home(".config", "systemd", "user"),
    home(".config", "plasma-workspace", "env"),
    home(".config", "plasma-workspace", "shutdown"),
    // Desktop entries and service menus run a command when the user opens them.
    home(".local", "share", "applications"),
    home(".local", "share", "kservices5"),
    home(".local", "share", "systemd", "user"),
    home(".local", "share", "gnome-shell", "extensions")
  ];
}

/**
 * Locations whose content runs LATER, outside the sandbox: the shell's startup
 * files, the programs a login starts, every directory on the user's `PATH`,
 * git's own config (aliases, hooks path, ssh command), and the credential
 * stores. A write there is code execution on the user's next command, so these
 * stay out of the shell's writable roots whoever granted them to the file tools.
 */
export function resolveDeferredExecutionPaths(input: DeferredExecutionInput = {}): string[] {
  const homeDir = input.homeDir ?? os.homedir();
  const platform = input.platform ?? process.platform;
  const home = (...parts: string[]) => path.join(homeDir, ...parts);
  const zshHome = input.zdotdir ?? process.env.ZDOTDIR;
  const pathDirs = (input.pathEnv ?? process.env.PATH ?? "")
    .split(path.delimiter)
    .filter((entry) => path.isAbsolute(entry));
  const secrets = resolveSandboxSecretDenyPaths(input);
  const candidates = [
    ...HOME_STARTUP_FILES.map((name) => home(name)),
    ...(zshHome && path.isAbsolute(zshHome)
      ? HOME_STARTUP_FILES.filter((name) => name.startsWith(".z")).map((name) =>
          path.join(zshHome, name)
        )
      : []),
    home(".config", "fish"),
    home(".config", "git"),
    ...loginStartLocations(homeDir, platform, input.appData ?? process.env.APPDATA),
    ...pathDirs,
    ...secrets.directories,
    ...secrets.files
  ];
  return [...new Set(candidates.flatMap((candidate) => spellingsOf(candidate)))];
}

export function spellingsOf(raw: string): string[] {
  const resolved = path.resolve(raw);
  const canonical = canonicalizeSandboxPath(raw);
  return canonical === resolved ? [canonical] : [canonical, resolved];
}

/**
 * True when a write root IS, lies inside, or CONTAINS a deferred-execution
 * location: a folder that holds `~/.zshrc` (the home), `~/Library/LaunchAgents`
 * (`~/Library`) or a PATH directory (`~/.local`) is as dangerous as the
 * location itself.
 */
export function overlapsDeferredExecution(
  root: string,
  deferred: readonly string[] = resolveDeferredExecutionPaths()
): boolean {
  const within = (inner: string, outer: string) =>
    inner === outer || inner.startsWith(outer.endsWith(path.sep) ? outer : `${outer}${path.sep}`);
  return spellingsOf(root).some((spelling) =>
    deferred.some((location) => within(spelling, location) || within(location, spelling))
  );
}

/**
 * Deferred-execution locations a write root would hand over: a root that
 * holds a startup file, login-started program or credential store (the home,
 * `~/Library`, `~/.config`) is writable as a whole, so each location inside
 * it must be carved back out (last-match-wins in Seatbelt, a read-only bind in
 * bubblewrap). A root that holds only `PATH` directories (a project whose
 * `node_modules/.bin` is on the runtime's `PATH`) keeps them writable.
 */
export function resolveDeferredWriteDenials(
  roots: readonly string[],
  input: DeferredExecutionInput = {}
): string[] {
  const within = (inner: string, outer: string) =>
    inner.startsWith(outer.endsWith(path.sep) ? outer : `${outer}${path.sep}`);
  const deferred = resolveDeferredExecutionPaths(input);
  const nonPath = resolveDeferredExecutionPaths({ ...input, pathEnv: "" });
  const holders = roots
    .flatMap(spellingsOf)
    .filter((root) => nonPath.some((location) => location === root || within(location, root)));
  if (holders.length === 0) return [];
  return deferred.filter((location) => holders.some((root) => within(location, root)));
}

/**
 * Both spellings of each secret path: the canonical one (Seatbelt matches
 * resolved paths) and the plain resolved one, for a path that does not exist
 * yet when the profile is built. Same home/config resolution as the writers
 * (`lockfile.ts`, `companion-token.ts` via `gui-server.ts`).
 */
export function resolveSandboxSecretDenyPaths(
  input: SandboxSecretDenyInput = {}
): SandboxSecretDenyPaths {
  const homeDir = input.homeDir ?? os.homedir();
  const appData = input.appData ?? process.env.APPDATA;
  const platform = input.platform ?? process.platform;
  const configDir = getGlobalConfigDir({
    platform,
    homeDir,
    ...(appData ? { appData } : {})
  });
  const credentials = credentialStorePaths(
    homeDir,
    platform,
    appData,
    input.localAppData ?? process.env.LOCALAPPDATA
  );
  return {
    directories: [
      getRuntimeRunDir(homeDir),
      getSecretBlobDir(configDir),
      // A command that could put its own socket there would be taken for the engine's host.
      ...[sharedHostDir({ platform }) ?? []].flat(),
      ...credentials.directories
    ].flatMap(spellingsOf),
    files: [getCompanionTokenPath(configDir), ...credentials.files].flatMap(spellingsOf)
  };
}
