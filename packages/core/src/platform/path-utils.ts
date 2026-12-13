import path from "node:path";

export type SupportedPlatform = NodeJS.Platform | "win32" | "darwin" | "linux";

export interface GlobalConfigDirInput {
  platform: SupportedPlatform;
  homeDir: string;
  appData?: string;
}

const APP_NAME = "mokun";

export function getGlobalConfigDir(input: GlobalConfigDirInput): string {
  if (input.platform === "win32") {
    const appDataDir = input.appData?.trim();
    if (appDataDir) {
      return path.join(appDataDir, APP_NAME);
    }
    return path.join(input.homeDir, "AppData", "Roaming", APP_NAME);
  }

  if (input.platform === "darwin") {
    return path.join(input.homeDir, "Library", "Application Support", APP_NAME);
  }

  return path.join(input.homeDir, ".config", APP_NAME);
}

/**
 * The global config dir of this process: `getGlobalConfigDir` over its
 * environment (`HOME` / `USERPROFILE`, `APPDATA`). A caller that already holds
 * the home folder, platform or environment passes it.
 */
export function getGlobalConfigDirFromEnv(
  options: {
    env?: Readonly<Record<string, string | undefined>>;
    platform?: SupportedPlatform;
    homeDir?: string;
  } = {}
): string {
  const env = options.env ?? process.env;
  return getGlobalConfigDir({
    platform: options.platform ?? process.platform,
    homeDir: options.homeDir ?? (env.HOME || env.USERPROFILE || ""),
    ...(env.APPDATA ? { appData: env.APPDATA } : {})
  });
}

/**
 * Runtime lease directory (`<home>/.mokun/run`). Each lockfile there carries
 * the IPC `authToken`, so the shell sandbox denies it (see
 * `resolveSandboxSecretDenyPaths`) — keep both sides reading this owner.
 */
export function getRuntimeRunDir(homeDir: string): string {
  return path.join(homeDir, ".mokun", "run");
}

/** File name of the stable iOS-companion IPC token inside the global config dir. */
export const COMPANION_TOKEN_FILE = "companion-token";

export function getCompanionTokenPath(configDir: string): string {
  return path.join(configDir, COMPANION_TOKEN_FILE);
}

/** Directory name of the runtime's DPAPI-sealed secrets (Windows) inside the global config dir. */
export const SECRET_BLOB_DIR = "secrets";

/**
 * Where the Windows secret store keeps DPAPI blobs. Readable only through the
 * user's own Windows login, so the shell sandbox denies it and backups skip it.
 */
export function getSecretBlobDir(configDir: string): string {
  return path.join(configDir, SECRET_BLOB_DIR);
}

/**
 * A Windows path without its `\\?\` verbatim prefix: `\\?\C:\a` is `C:\a` and
 * `\\?\UNC\srv\share` is `\\srv\share`. A native `canonicalize` returns the
 * verbatim form, which `path.relative` and every prefix check treat as another
 * volume than the plain spelling of the same folder; any other string stays.
 */
export function stripWindowsVerbatimPrefix(value: string): string {
  if (/^\\\\[?.]\\[A-Za-z]:(?:\\|$)/.test(value)) return value.slice(4);
  const unc = /^\\\\[?.]\\UNC\\/i.exec(value);
  return unc ? `\\\\${value.slice(unc[0].length)}` : value;
}

/**
 * A `path.relative` result that leaves its base: `..` itself, a `..` segment
 * first, or another root. A name that merely starts with two dots (`..notes`)
 * is inside.
 */
export function isEscapingRelative(relativePath: string): boolean {
  return (
    relativePath === ".." ||
    relativePath.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relativePath)
  );
}

/** `childPath` lies strictly below `parentPath`. */
export function isPathInside(parentPath: string, childPath: string): boolean {
  const relativePath = path.relative(parentPath, childPath);
  return relativePath !== "" && !isEscapingRelative(relativePath);
}

/** `childPath` is `parentPath` or lies below it. */
export function isPathInsideOrSame(parentPath: string, childPath: string): boolean {
  return !isEscapingRelative(path.relative(parentPath, childPath));
}
