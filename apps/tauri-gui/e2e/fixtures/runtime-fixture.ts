/**
 * Shared E2E fixtures and selectors.
 *
 * E2E uses the **real** sidecar against a deterministic local provider stub;
 * there is no mock runtime here. Keep selectors in one place so the specs and
 * the Swift visual-parity manifest can reference the same names.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RUNTIME_RUN_DIR = path.join(os.homedir(), ".mokun", "run");

export interface RuntimeLeaseProcess {
  pid: number;
  pgid: number;
}

export const SELECTORS = {
  chatSection: 'section[aria-label="Chat"]',
  transcript: '[aria-label="Transcript"]',
  composer: 'textarea[aria-label="Message"]',
  sendButton: "button=Send",
  cancelButton: "button=Cancel",
  sidebar: 'nav[aria-label="Sessions"]',
  inspector: 'section[aria-label="Inspector"]'
} as const;

/** Absolute path to the built app binary under test. */
export function appBinaryPath(): string {
  if (process.env.MOKUN_APP_BINARY) return process.env.MOKUN_APP_BINARY;
  return path.resolve(HERE, "../../src-tauri/target/release/mokun-tauri");
}

/**
 * Read only live Mokun leases. The lease is the runtime's existing ownership
 * plane; do not use a global `node.exe`/`pgrep` sweep in a desktop test.
 */
export function runtimeLeaseProcesses(): RuntimeLeaseProcess[] {
  if (!existsSync(RUNTIME_RUN_DIR)) return [];
  const processes: RuntimeLeaseProcess[] = [];
  for (const name of readdirSync(RUNTIME_RUN_DIR)) {
    if (!name.endsWith(".json")) continue;
    try {
      const lease = JSON.parse(readFileSync(path.join(RUNTIME_RUN_DIR, name), "utf8")) as {
        pid?: unknown;
        pgid?: unknown;
      };
      const pid = typeof lease.pid === "number" ? lease.pid : 0;
      const pgid = typeof lease.pgid === "number" ? lease.pgid : pid;
      if (pid > 0 && pgid > 0 && isLiveMokunRuntime(pid)) processes.push({ pid, pgid });
    } catch {
      // A lease can be between atomic replacement and cleanup.
    }
  }
  return processes;
}

function isLiveMokunRuntime(pid: number): boolean {
  try {
    const command =
      process.platform === "win32"
        ? readWindowsCommandLine(pid)
        : execFileSync("ps", ["-o", "command=", "-p", String(pid)], {
            encoding: "utf8",
            timeout: 2_000
          });
    return command.includes("host-dist/bin.js gui run");
  } catch {
    return false;
  }
}

function readWindowsCommandLine(pid: number): string {
  const script = `(Get-CimInstance Win32_Process -Filter "ProcessId = ${pid}").CommandLine`;
  for (const executable of ["powershell.exe", "pwsh.exe"]) {
    try {
      return execFileSync(executable, ["-NoProfile", "-NonInteractive", "-Command", script], {
        encoding: "utf8",
        timeout: 2_000
      });
    } catch {
      // Try the other PowerShell name before declaring the lease stale.
    }
  }
  return "";
}

/** Wait until the shell reports a ready connection in the top bar. */
export async function waitForRuntimeReady(timeoutMs = 60_000): Promise<void> {
  const status = await $(`[role="status"]`);
  await status.waitForDisplayed({ timeout: timeoutMs });
  await browser.waitUntil(async () => (await status.getText()).includes("Connected"), {
    timeout: timeoutMs,
    timeoutMsg: "runtime did not report a ready connection"
  });
}

/** Session ids created by the running runtime, in creation order. */
export async function createSession(): Promise<void> {
  await (await $("button=New chat")).click();
}
