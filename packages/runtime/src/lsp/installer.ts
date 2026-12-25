/**
 * One-click install for npm-based language servers.
 *
 * Installs into Mokun's managed prefix (`managed-dir.ts`) with a non-interactive
 * npm invocation of exact, committed versions (`lsp-pin.json`). Servers whose install method is `manual`
 * are never driven from here: rustup, go, and pip own their own toolchains,
 * and reaching into them from a GUI app is how you corrupt a user's setup.
 * Those rows show the command instead.
 */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { hostSpawnCwd } from "../platform/host-spawn-cwd.js";
import { getLoginShellEnv } from "../platform/login-shell-env.js";
import { getLspServerConfig, pinnedNpmSpecs } from "./catalog.js";
import { getManagedLspDir } from "../diagnostics/lsp-managed-dir.js";
import { shutdownWorkspaceLsp } from "./server-session.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import { truncate } from "../utils/text-utils.js";

const execFileAsync = promisify(execFile);

/** npm can be slow on a cold cache; a server install is a deliberate user action. */
const INSTALL_TIMEOUT_MS = 180_000;

export interface LspInstallResult {
  success: boolean;
  serverId: string;
  message: string;
}

/**
 * Locate npm without trusting PATH.
 *
 * The login-shell environment usually supplies it, but that lookup can come
 * back empty (a shell with no rc file, a locked-down account). npm ships beside
 * the node binary that is currently executing this code, which is the one
 * location that is true by construction — so it is the fallback.
 */
export function resolveNpmCommand(env: NodeJS.ProcessEnv = process.env): string | null {
  for (const dir of (env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, "npm");
    if (existsSync(candidate)) return candidate;
  }
  const besideNode = path.join(path.dirname(process.execPath), "npm");
  return existsSync(besideNode) ? besideNode : null;
}

/**
 * npm is a script with a `#!/usr/bin/env node` shebang, so finding the npm
 * binary is only half the job — the child still has to be able to find `node`.
 * Under launchd's PATH it cannot, and npm dies with a bare
 * "env: node: No such file or directory". Prepending the directory of the node
 * that is running us fixes it, and picks the right node by construction.
 */
export function withNodeOnPath(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const nodeDir = path.dirname(process.execPath);
  const current = env.PATH ?? "";
  if (current.split(path.delimiter).includes(nodeDir)) return env;
  return { ...env, PATH: current ? `${nodeDir}${path.delimiter}${current}` : nodeDir };
}

/** Arguments of the managed-prefix install of `specs` (`package@exact-version`). */
export function npmInstallArgs(prefix: string, specs: string[]): string[] {
  return [
    "install",
    "--prefix",
    prefix,
    "--global",
    "--no-audit",
    "--no-fund",
    // A language server is a leaf tool; running package lifecycle scripts
    // from a GUI click is an execution path we do not want to own.
    "--ignore-scripts",
    ...specs
  ];
}

const installing = new Map<string, Promise<LspInstallResult>>();

/** Concurrent calls for one server share one npm run: two installs into the same prefix corrupt it. */
export async function installLspServer(
  serverId: string,
  workspaceRoot: string
): Promise<LspInstallResult> {
  let run = installing.get(serverId);
  if (!run) {
    run = installPackages(serverId).finally(() => installing.delete(serverId));
    installing.set(serverId, run);
  }
  const result = await run;
  if (!result.success) return result;
  // A server process started before the install still points at the old (or
  // absent) binary. Drop the cached clients so the next request re-detects.
  await shutdownWorkspaceLsp(workspaceRoot).catch((error: unknown) => {
    noteSuppressedError("installer.installLspServer", error, "probe");
  });
  return result;
}

async function installPackages(serverId: string): Promise<LspInstallResult> {
  const config = getLspServerConfig(serverId);
  if (!config) {
    return { success: false, serverId, message: `Unknown language server '${serverId}'.` };
  }
  const install = config.install;
  if (!install || install.method !== "npm") {
    return {
      success: false,
      serverId,
      message: install?.manualCommand
        ? `${config.label ?? serverId} ships with its own toolchain. Run: ${install.manualCommand}`
        : `${config.label ?? serverId} cannot be installed automatically.`
    };
  }
  const packages = install.packages ?? [];
  if (packages.length === 0) {
    return { success: false, serverId, message: `No packages configured for '${serverId}'.` };
  }
  const { specs, unpinned } = pinnedNpmSpecs(install);
  if (unpinned.length > 0) {
    return {
      success: false,
      serverId,
      message: `No pinned version for ${unpinned.join(", ")}; run \`npm run lsp:update-pins\`.`
    };
  }

  const shellEnv = withNodeOnPath(getLoginShellEnv());
  const npmCommand = resolveNpmCommand(shellEnv);
  if (!npmCommand) {
    return {
      success: false,
      serverId,
      message:
        "Could not find npm. Install Node.js, or install this server yourself with: npm install -g " +
        specs.join(" ")
    };
  }

  const prefix = getManagedLspDir();
  try {
    await mkdir(prefix, { recursive: true });
    await execFileAsync(npmCommand, npmInstallArgs(prefix, specs), {
      // Not the workspace: a project `.npmrc` would redirect the registry.
      cwd: hostSpawnCwd(),
      timeout: INSTALL_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      // Without the login-shell environment, a Dock-launched app cannot even
      // find `npm` — its PATH comes from launchd. This is the same gap the
      // managed install directory exists to close on the resolution side.
      env: shellEnv
    });
  } catch (err) {
    const detail = unknownErrorMessage(err);
    return {
      success: false,
      serverId,
      message: `npm install failed: ${truncate(detail.split("\n").slice(0, 3).join(" "), 400, "")}`
    };
  }

  return {
    success: true,
    serverId,
    message: `${config.label ?? serverId} installed. It is now used for ${config.fileTypes.join(", ")} files.`
  };
}
