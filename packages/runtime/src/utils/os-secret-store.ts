/**
 * OS secure store for secrets the RUNTIME itself creates (MCP OAuth tokens).
 *
 * Provider API keys are user-typed and owned by the clients (Swift
 * `KeychainService`, Tauri `credentials.rs`), injected into `updateSettings`.
 * That path cannot carry runtime-originated, rotating credentials: an OAuth
 * refresh rotates the refresh token mid-run, headless `mokun exec` has no
 * client, and MCP servers reconnect before a client attaches. So the runtime
 * talks to the same OS store directly through the platform's own CLI:
 *  - macOS: `/usr/bin/security` (login Keychain — the store `KeychainService` uses)
 *  - Linux: `secret-tool` (Secret Service — the store the Tauri keyring uses)
 *  - Windows: DPAPI through the built-in `powershell.exe` (`ConvertFrom-SecureString`
 *    without a key = CurrentUser DPAPI, the same protection the Credential
 *    Manager applies); the sealed blob lives in `getSecretBlobDir(configDir)`.
 *    One backend for the GUI sidecar AND headless `mokun exec`, so both read
 *    the same data key — no second key home in the Tauri keyring.
 *  - elsewhere / unavailable: `null` → callers keep their 0600 file.
 *
 * Only SHORT values belong here (the interactive `security -i` line buffer
 * is ~4 kB, and values never ride argv): callers store one data key and seal
 * bulk secrets with it (`mcp/mcp-oauth-store.ts`).
 */

import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { getGlobalConfigDirFromEnv, getSecretBlobDir } from "@mokun/core";

import type { OsSecretStore, SecretCommandRunner } from "./os-secret-core.js";
import { createMacosKeychainStore, MACOS_SECURITY } from "./os-secret-macos.js";
import { createSecretServiceStore } from "./os-secret-linux.js";
import { createWindowsDpapiStore, windowsPowershellPath } from "./os-secret-windows.js";

export {
  runSecretCommand,
  type OsSecretStore,
  type OsSecretStoreKind,
  type SecretCommandResult,
  type SecretCommandRunner
} from "./os-secret-core.js";
export { windowsDpapiUnprotect } from "./os-secret-windows.js";

/** In-process store for tests and for callers that inject their own backend. */
export function createMemorySecretStore(initial: Record<string, string> = {}): OsSecretStore {
  const values = new Map(Object.entries(initial));
  return {
    kind: "memory",
    get: (account) => Promise.resolve(values.get(account)),
    set: (account, value) => {
      values.set(account, value);
      return Promise.resolve();
    },
    add: (account, value) => {
      if (values.has(account)) return Promise.resolve(false);
      values.set(account, value);
      return Promise.resolve(true);
    }
  };
}

/** Windows runs `node.exe` for `node`: the extensions PATHEXT lists. */
const DEFAULT_WINDOWS_PATHEXT = ".COM;.EXE;.BAT;.CMD";

export interface FindOnPathOptions {
  /** The platform whose path syntax and executable naming apply (default: this process's). */
  platform?: NodeJS.Platform;
  /** `PATHEXT` as the environment holds it; only read on win32. */
  pathExt?: string;
}

export function findOnPath(
  binary: string,
  envPath: string | undefined,
  fileExists: (filePath: string) => boolean,
  options: FindOnPathOptions = {}
): string | null {
  const win = (options.platform ?? process.platform) === "win32";
  const pathApi = win ? path.win32 : path;
  const extensions = win
    ? (options.pathExt?.trim() || DEFAULT_WINDOWS_PATHEXT).split(";").filter(Boolean)
    : [];
  // Like cmd: a name without an extension runs only as one of PATHEXT's, never
  // bare (Node ships an extensionless `npm` shell script beside `npm.cmd`).
  const names =
    win && !pathApi.extname(binary) ? extensions.map((extension) => binary + extension) : [binary];
  for (const dir of (envPath ?? "").split(pathApi.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = pathApi.join(dir, name);
      if (fileExists(candidate)) return candidate;
    }
  }
  return null;
}

export interface ResolveOsSecretStoreInput {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  /** `$HOME` as the process sees it vs the account's real home. */
  homeDir?: string;
  accountHomeDir?: string;
  /** Global config dir (Windows blob home); defaults to the platform's. */
  configDir?: string;
  fileExists?: (filePath: string) => boolean;
  run?: SecretCommandRunner;
  /** Keychain / Secret Service name; the runtime's own by default. */
  service?: string;
}

function accountHome(): string | undefined {
  try {
    return os.userInfo().homedir;
  } catch (error) {
    console.warn("[secret-store] cannot read the account home directory:", error);
    return undefined;
  }
}

/**
 * The OS store for this process, or `null` when the caller must keep its 0600
 * file: `MOKUN_SECRET_STORE=file`, a redirected `$HOME` (isolated eval / test
 * homes must never write the user's real Keychain), or a missing `security` /
 * `secret-tool` / `powershell.exe`.
 */
export function resolveOsSecretStore(input: ResolveOsSecretStoreInput = {}): OsSecretStore | null {
  const env = input.env ?? process.env;
  if ((env.MOKUN_SECRET_STORE ?? "").trim().toLowerCase() === "file") return null;
  const homeDir = input.homeDir ?? os.homedir();
  const realHome = "accountHomeDir" in input ? input.accountHomeDir : accountHome();
  if (!realHome || path.resolve(homeDir) !== path.resolve(realHome)) return null;
  const platform = input.platform ?? process.platform;
  const fileExists = input.fileExists ?? existsSync;
  if (platform === "darwin") {
    return fileExists(MACOS_SECURITY) ? createMacosKeychainStore(input.run, input.service) : null;
  }
  if (platform === "linux") {
    if (!env.DBUS_SESSION_BUS_ADDRESS) return null;
    const secretTool = findOnPath("secret-tool", env.PATH, fileExists);
    return secretTool ? createSecretServiceStore(secretTool, input.run, input.service) : null;
  }
  if (platform === "win32") {
    const powershell = windowsPowershellPath(env);
    if (!fileExists(powershell)) return null;
    const configDir = input.configDir ?? getGlobalConfigDirFromEnv({ platform, homeDir, env });
    return createWindowsDpapiStore(powershell, getSecretBlobDir(configDir), input.run);
  }
  return null;
}

let shared: OsSecretStore | null | undefined;

/** Process-wide resolution of {@link resolveOsSecretStore} (the OS store is per user, not per session). */
export function sharedOsSecretStore(): OsSecretStore | null {
  if (shared === undefined) shared = resolveOsSecretStore();
  return shared;
}
