import { spawn, type ChildProcess } from "node:child_process";
import {
  chmodSync,
  closeSync,
  existsSync,
  openSync,
  realpathSync,
  renameSync,
  statSync
} from "node:fs";
import path from "node:path";

import { noteSuppressedError, unknownErrorMessage } from "@mokun/runtime";

import { ensureRuntime, type RuntimeMode } from "../gui/runtime-ensure.js";

export const RUNTIME_USAGE = "usage: mokun runtime ensure --workspace <folder> [--mode code|chat]";

/**
 * A shared runtime's log above this is set aside (one previous file) at the next start.
 * @provenance cap
 */
const MAX_RUNTIME_LOG_BYTES = 5 * 1024 * 1024;

/** Environment of the caller's that describes the caller's own child, not a shared runtime. */
const CALLER_ONLY_ENV = [
  "MOKUN_PARENT_PID",
  "MOKUN_STOP_ON_STDIN_EOF",
  "MOKUN_PROVIDER_KEYS_FROM_HOST",
  "MOKUN_COMPANION",
  "MOKUN_CHAT_PROJECT_ROOT"
];

/**
 * The environment of a shared runtime. The sandbox floor is the desktop client's: whoever
 * attaches must not get a weaker runtime than its own app would have started.
 */
export function sharedRuntimeEnv(
  mode: RuntimeMode,
  env: NodeJS.ProcessEnv,
  bundle: Record<string, string> = bundledResourceEnv(process.execPath)
): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {
    ...bundle,
    ...env,
    MOKUN_GUI_MODE: mode,
    MOKUN_OS_SHELL_SANDBOX_FLOOR: "require",
    // No terminal of its own to give a command.
    MOKUN_FORCE_FILE_BACKED_SHELL: "1"
  };
  for (const name of CALLER_ONLY_ENV) delete out[name];
  return out;
}

/**
 * Where an app's bundled runtime finds the app's resources. An app hands these to a runtime it
 * starts; a shared runtime started from the same bundle reads them off the bundled Node's place,
 * so it serves the app's speech models and tools to whoever attaches.
 */
export function bundledResourceEnv(
  execPath: string,
  exists: (file: string) => boolean = existsSync
): Record<string, string> {
  const nodeDir = path.dirname(execPath);
  // The macOS app keeps Node beside `runtime/`, the Windows and Linux apps inside it.
  const layouts: Array<[resources: string, bundleRoot: string]> = [
    [nodeDir, path.join(nodeDir, "runtime")]
  ];
  if (path.basename(nodeDir) === "runtime") layouts.push([path.dirname(nodeDir), nodeDir]);
  for (const [resources, bundleRoot] of layouts) {
    if (exists(path.join(bundleRoot, "host-dist", "bin.js"))) {
      return { MOKUN_RESOURCES: resources, MOKUN_BUNDLE_ROOT: bundleRoot };
    }
  }
  return {};
}

function openLog(file: string): number {
  try {
    if (statSync(file).size > MAX_RUNTIME_LOG_BYTES) renameSync(file, `${file}.old`);
  } catch (error) {
    noteSuppressedError("runtime.openLog", error, "probe"); // No log yet.
  }
  const fd = openSync(file, "a", 0o600);
  chmodSync(file, 0o600);
  return fd;
}

/** `runtime serve`, detached in its own session, everything it prints in `logFile`. */
function launchShared(workspace: string, mode: RuntimeMode, logFile: string): ChildProcess {
  const log = openLog(logFile);
  try {
    return spawn(
      process.execPath,
      [...process.execArgv, process.argv[1]!, "runtime", "serve", "--workspace", workspace],
      {
        cwd: workspace,
        env: sharedRuntimeEnv(mode, process.env),
        stdio: ["ignore", log, log],
        detached: true,
        windowsHide: true
      }
    );
  } finally {
    closeSync(log);
  }
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

/** `mokun runtime ensure`: one JSON line on stdout, the ready line or `{error}`. */
async function runEnsure(args: string[]): Promise<number> {
  const folder = option(args, "--workspace");
  const mode = option(args, "--mode") ?? "code";
  if (!folder || (mode !== "code" && mode !== "chat")) {
    console.error(RUNTIME_USAGE);
    return 2;
  }
  let workspace: string;
  try {
    workspace = realpathSync(folder);
  } catch (error) {
    console.error(`mokun runtime ensure: ${unknownErrorMessage(error)}`);
    return 2;
  }
  const outcome = await ensureRuntime({
    workspace,
    mode,
    launch: (logFile) => launchShared(workspace, mode, logFile)
  });
  if (!outcome.ok) {
    console.error(`mokun runtime ensure: ${outcome.message}`);
    const { code, message } = outcome;
    process.stdout.write(`${JSON.stringify({ error: { code, message } })}\n`);
    return 1;
  }
  if (outcome.warning) console.error(`mokun runtime ensure: ${outcome.warning}`);
  process.stdout.write(`${JSON.stringify(outcome.ready)}\n`);
  return 0;
}

/**
 * `mokun runtime ensure` for clients; `runtime serve` is what it starts (no ready line, the
 * lease carries port and token).
 */
export async function runRuntimeCommand(args: string[]): Promise<number> {
  if (args[1] === "ensure") return runEnsure(args.slice(2));
  const workspace = option(args, "--workspace");
  if (!workspace) {
    console.error(RUNTIME_USAGE);
    return 2;
  }
  const { runGuiServer } = await import("../gui-server.js");
  return runGuiServer({ workspace, lifetime: "clients" });
}
