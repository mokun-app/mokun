/** Attach to the code runtime that serves this folder; start one when none does. */

import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { hashWorkspace, listLiveRuntimeLeases } from "@mokun/runtime";

import { probeRuntime, type RuntimeHealth } from "./health.js";
import type { RuntimeEndpoint } from "./transport.js";

export interface DiscoveredRuntime extends RuntimeEndpoint, RuntimeHealth {
  /** Set when this TUI started the runtime and therefore stops it. */
  child: ChildProcess | null;
  logFile: string | null;
}

/** @provenance design */
const START_TIMEOUT_MS = 60_000;
/** @provenance design */
const POLL_MS = 150;

function findLease(workspaceHash: string): RuntimeEndpoint | null {
  const lease = listLiveRuntimeLeases().find(
    (entry) => entry.mode === "code" && entry.workspaceHash === workspaceHash
  );
  return lease ?? null;
}

function hostBin(): string {
  const override = process.env.MOKUN_TUI_HOST_BIN;
  if (override) return override;
  // Walk up: this file sits at different depths as a source and as the built bundle.
  for (let dir = path.dirname(fileURLToPath(import.meta.url)); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, "packages/host/dist/bin.js");
    if (existsSync(candidate)) return candidate;
    if (dir === path.dirname(dir)) throw new Error("No Mokun runtime found next to the TUI");
  }
}

/** The lease of the runtime just started; null when it ended or never wrote one. */
async function awaitLease(child: ChildProcess, hash: string): Promise<RuntimeEndpoint | null> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline && child.exitCode === null) {
    const lease = findLease(hash);
    if (lease) return lease;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  return null;
}

export async function discoverRuntime(folder: string): Promise<DiscoveredRuntime> {
  const workspace = realpathSync(folder);
  const hash = hashWorkspace(workspace);
  const running = findLease(hash);
  if (running) {
    return { ...running, ...(await probeRuntime(running)), child: null, logFile: null };
  }

  const logDir = path.join(os.homedir(), ".mokun", "logs");
  mkdirSync(logDir, { recursive: true, mode: 0o700 });
  const logFile = path.join(logDir, `tui-runtime-${hash}.log`);
  const log = openSync(logFile, "a", 0o600);
  const child = spawn(process.execPath, [hostBin(), "gui", "run", "--workspace", workspace], {
    cwd: workspace,
    env: { ...process.env, MOKUN_PARENT_PID: String(process.pid), MOKUN_GUI_MODE: "code" },
    stdio: ["ignore", log, log],
    // Its own session: a shell it starts must not take the terminal from the TUI.
    detached: process.platform !== "win32"
  });
  closeSync(log);
  try {
    const lease = await awaitLease(child, hash);
    if (lease) return { ...lease, ...(await probeRuntime(lease)), child, logFile };
    throw new Error(`The Mokun runtime did not start. Log: ${logFile}`);
  } catch (error) {
    child.kill("SIGTERM");
    throw error;
  }
}
