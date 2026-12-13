/**
 * A repository the Windows sandbox created belongs to the `srt-sandbox`
 * account: the command ran as that account, and Windows makes the creator the
 * owner. Git outside the sandbox — the user's own and every host git call of
 * the runtime — then refuses it ("dubious ownership"). Before the host runs git
 * on a repository, the work tree and git dir that account owns are handed back
 * to the user, who may take ownership without elevation: the folder ACL they
 * inherit gives the user WRITE_OWNER.
 *
 * Only an inert repository is handed back (`controlIsInert`): a hook, filter
 * or program-naming key the sandbox wrote would otherwise run in the user's own
 * git, outside the fence, so such a repository stays foreign and git keeps
 * refusing it.
 */

import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";

import type { GitDirs } from "../git-control-fingerprint.js";
import { buildUserToolEnv } from "../../platform/user-tool-env.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface SandboxAccounts {
  /** SID of the `srt-sandbox` account commands run as. */
  sandboxSid: string;
  /** SID of the user the runtime runs as. */
  userSid: string;
  /** Whether the sandbox account could have written `target` (a granted write root covers it). */
  covers: (target: string) => boolean;
}

export interface RepositoryOwnershipDeps {
  /** null while no Windows sandbox session exists. */
  accounts: () => SandboxAccounts | null;
  /** Whether host git accepts the repository as it is (no `safe.directory`). */
  gitAccepts: (toplevel: string) => boolean;
  /** Owner SID of each path, in order; null where it could not be read. */
  ownersOf: (paths: readonly string[]) => (string | null)[];
  setOwner: (target: string, sid: string) => void;
  log?: (line: string) => void;
}

/** Identity of a git dir: a repository deleted and created again is looked at again. */
function identityOf(gitDir: string): string | null {
  const stat = statSync(gitDir, { throwIfNoEntry: false });
  return stat ? `${stat.ino}:${stat.birthtimeMs}` : null;
}

/** `(dirs, inert)` → hands a sandbox-owned, inert repository back to the user; each one is looked at once. */
export function createRepositoryOwnershipClaim(
  deps: RepositoryOwnershipDeps
): (dirs: GitDirs, inert: () => boolean) => void {
  const seen = new Map<string, string>();
  return (dirs, inert) => {
    const accounts = deps.accounts();
    if (!accounts) return;
    const identity = identityOf(dirs.gitDir);
    if (!identity || seen.get(dirs.gitDir) === identity) return;
    seen.set(dirs.gitDir, identity);
    const paths = [dirs.toplevel, dirs.gitDir, ...(dirs.pointerFile ? [dirs.pointerFile] : [])];
    if (!paths.every((target) => accounts.covers(target)) || deps.gitAccepts(dirs.toplevel)) {
      return;
    }
    const owners = deps.ownersOf(paths);
    const owned = paths.filter((_, index) => owners[index] === accounts.sandboxSid);
    if (owned.length === 0) return;
    if (!inert()) {
      deps.log?.(
        `[shell-sandbox] ${dirs.toplevel}: created in the sandbox and its git control files run programs; left to the sandbox account`
      );
      return;
    }
    for (const target of owned) deps.setOwner(target, accounts.userSid);
    deps.log?.(`[shell-sandbox] ${dirs.toplevel}: repository created in the sandbox handed back`);
  };
}

/**
 * Owner reads and writes are one-shot system tools; bound them like the git probe.
 * @provenance cap
 */
const OWNER_TOOL_TIMEOUT_MS = 15_000;

function powershellLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/** Owner SIDs through PowerShell's `Get-Acl` (Node has no owner read on Windows). */
export function windowsOwnersOf(paths: readonly string[]): (string | null)[] {
  const script = paths
    .map(
      (target) =>
        `try { (Get-Acl -LiteralPath ${powershellLiteral(target)}).GetOwner([Security.Principal.SecurityIdentifier]).Value } catch { '' }`
    )
    .join("; ");
  try {
    const lines = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", script],
      {
        encoding: "utf8",
        timeout: OWNER_TOOL_TIMEOUT_MS,
        windowsHide: true,
        env: buildUserToolEnv()
      }
    )
      .split(/\r?\n/)
      .map((line) => line.trim());
    return paths.map((_, index) => lines[index] || null);
  } catch (error) {
    noteSuppressedError("windows-repo-ownership.ownersOf", error, "best-effort");
    return paths.map(() => null);
  }
}

/** `icacls /setowner` changes the owner only, never the ACL. */
export function windowsSetOwner(target: string, sid: string): void {
  try {
    execFileSync("icacls", [target, "/setowner", `*${sid}`, "/Q"], {
      timeout: OWNER_TOOL_TIMEOUT_MS,
      windowsHide: true,
      stdio: "ignore",
      env: buildUserToolEnv()
    });
  } catch (error) {
    noteSuppressedError("windows-repo-ownership.setOwner", error, "best-effort");
  }
}

let accountsSource: () => SandboxAccounts | null = () => null;

/** The Windows sandbox session announces its accounts here (null when it ends). */
export function setSandboxAccountsSource(source: () => SandboxAccounts | null): void {
  accountsSource = source;
}

/** The accounts of the live Windows sandbox session; null elsewhere. */
export function sandboxAccounts(): SandboxAccounts | null {
  return process.platform === "win32" ? accountsSource() : null;
}
