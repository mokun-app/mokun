/**
 * Starts a helper that speaks a protocol over stdio and runs project code on the
 * way: a language server (tsserver plugins, build scripts, proc macros) or a
 * debug adapter. Every such spawn takes the shell sandbox plan; a plan without
 * an OS sandbox is refused unless the user turned the sandbox off or approved
 * this one start.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import os from "node:os";

import { buildUserToolEnv } from "../platform/user-tool-env.js";
import { resolveShellSpawnPlan } from "./resolve-shell-spawn-plan.js";
import { getShellSandboxRuntimeConfig } from "./sandbox-runtime-config.js";

export interface ToolServerSpawnOptions {
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  /** The workspace the helper is contained to. */
  sandboxWorkspace: string;
  /** Read-only host paths the helper needs (its install dir, toolchain). */
  extraReadOnlyPaths?: string[];
  /** The user approved this start outside the sandbox (never a tool argument). */
  approvedOutsideSandbox?: boolean;
  /** Own process group, so that what the helper started ends with it. */
  detached?: boolean;
}

/** The plan came back without an OS sandbox and nobody allowed that. */
export class NoToolServerSandboxError extends Error {
  constructor(readonly reason?: string) {
    super(`no OS sandbox${reason ? ` (${reason})` : ""}`);
    this.name = "NoToolServerSandboxError";
  }
}

export function spawnToolServer(options: ToolServerSpawnOptions): ChildProcessWithoutNullStreams {
  const systemTmpDir = os.tmpdir();
  // Project code runs with no consent prompt, so the child gets the same
  // environment as shell tools: the login-shell toolchain PATH, never the
  // runtime's IPC tokens or provider credentials.
  const env = {
    ...buildUserToolEnv(),
    TMPDIR: systemTmpDir,
    TEMP: systemTmpDir,
    TMP: systemTmpDir,
    ...(options.env ?? {})
  };
  const argv = [options.command, ...(options.args ?? [])];
  const approved = options.approvedOutsideSandbox === true;
  const plan = resolveShellSpawnPlan({
    command: argv.join(" "),
    workspaceRoot: options.sandboxWorkspace,
    env,
    wrapCommand: (command) => command,
    transport: "pipe",
    directArgv: argv,
    ...(approved ? { escalate: true } : {}),
    ...(options.extraReadOnlyPaths ? { extraReadOnlyPaths: options.extraReadOnlyPaths } : {})
  });
  // Sandbox mode "off" is the user's own opt-out, as for the unattended auto-runs.
  if (!plan.sandboxed && !approved && getShellSandboxRuntimeConfig().mode !== "off") {
    throw new NoToolServerSandboxError(plan.passthroughReason);
  }
  return spawn(plan.argv[0] ?? options.command, plan.argv.slice(1), {
    cwd: options.cwd ?? process.cwd(),
    env: plan.env,
    stdio: ["pipe", "pipe", "pipe"],
    ...(options.detached ? { detached: true } : {})
  });
}
