/**
 * Runs one command hook: spawn (host for user-authored files, the agent shell
 * sandbox for skill hooks), Claude-compatible exit semantics (exit 2 blocks,
 * 126/127 = could not run, never silent) and JSON output parsing.
 */

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { stripHostOnlyEnv } from "../platform/host-only-env.js";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import { killProcessGroup } from "../platform/process-group.js";
import { hookRunEnv, resolveSkillHookSpawnPlan } from "./skill-hook-spawn.js";
import type { MokunCommandHook } from "./hook-config-types.js";
import { asRecord } from "../utils/unknown-record.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { childInput } from "../utils/child-input.js";

const DEFAULT_TIMEOUT_MS = 10_000;
/** The longest a hook may take, whatever it declares. @provenance external */
const MAX_TIMEOUT_MS = 600_000;
export const MAX_HOOK_OUTPUT_CHARS = 24_000; // @provenance cap
const MAX_OUTPUT_CHARS = MAX_HOOK_OUTPUT_CHARS;

export interface HookRunResult {
  blocked: boolean;
  reason?: string;
  additionalContext?: string;
  systemMessage?: string;
  /**
   * Hooks that did not complete — spawn error, exit 126 (not executable) or
   * 127 (not found), a timeout, a crash (any other non-zero exit) or output cut
   * off before its decision — so whatever they check may not have happened.
   * Claude's exit semantics are unchanged (only exit 2 blocks), but this is never silent:
   * the tool middleware appends it to the tool result (model + transcript)
   * and it is folded into `systemMessage` for the prompt/stop callers.
   */
  notRun?: string[];
  /**
   * PreToolUse `permissionDecision: "allow"` — skip the permission dialog for
   * this call. The permission middleware still asks for a flagged
   * (destructive / secret) shell command and secret writes stay denied.
   */
  allow?: boolean;
  /** PreToolUse `permissionDecision: "ask"` — the user decides this call; the text is the hook's reason. */
  ask?: string;
  /** PreToolUse `updatedInput` — replaces the call's arguments before the pre-guards run. */
  updatedInput?: Record<string, unknown>;
}

/** Exit codes `/bin/sh -c` uses when the command itself could not be executed. */
const COMMAND_NOT_RUN_EXIT_CODES: ReadonlySet<number> = new Set([126, 127]);

/** The "- …" list of hooks that could not run — the language-free part of their notice. */
export function formatHookList(notRun: readonly string[]): string {
  return notRun.map((line) => `- ${line}`).join("\n");
}

/** Model-facing block for hooks that could not run (`HookRunResult.notRun`); the user sees the `hook_not_run` notice. */
export function formatHooksNotRun(notRun: readonly string[] | undefined): string {
  if (!notRun || notRun.length === 0) return "";
  return `[hook could not run — its check did not happen]\n${formatHookList(notRun)}`;
}

/**
 * `skill-sandbox`: the agent shell sandbox plan (`skill-hook-spawn.ts`), own
 * process group so a timeout stops the whole tree. `project-host`: a hook from
 * the repository or an imported file, consented to by the user — host shell,
 * but the credential-stripped tool environment (`buildUserToolEnv`), because
 * the repository chose the command. `user-host`: the user's own hook files
 * outside every workspace — host shell, the runtime's full environment. Both
 * host modes run in their own process group off Windows.
 */
export type HookSpawnMode = "skill-sandbox" | "project-host" | "user-host";

interface HookChild {
  child: ChildProcessWithoutNullStreams;
  stop: () => void;
}

function spawnHookChild(
  hook: MokunCommandHook,
  workspaceRoot: string,
  event: string,
  mode: HookSpawnMode
): HookChild {
  if (mode !== "skill-sandbox") {
    const grouped = process.platform !== "win32";
    const extra = { ...hook.env, ...hookRunEnv(workspaceRoot, event) };
    const child = spawn(hook.command, {
      cwd: workspaceRoot,
      shell: true,
      detached: grouped,
      stdio: ["pipe", "pipe", "pipe"],
      env:
        mode === "project-host"
          ? buildUserToolEnv(extra)
          : { ...stripHostOnlyEnv(process.env), ...extra }
    });
    return {
      child,
      stop: () => (grouped ? killProcessGroup(child.pid) : child.kill("SIGTERM"))
    };
  }
  const plan = resolveSkillHookSpawnPlan({
    command: hook.command,
    workspaceRoot,
    event,
    hookEnv: hook.env
  });
  const [binary, ...args] = plan.argv;
  if (!binary) throw new Error("hook spawn plan missing executable");
  const child = spawn(binary, args, {
    cwd: workspaceRoot,
    env: plan.env,
    detached: true,
    stdio: ["pipe", "pipe", "pipe"]
  });
  return { child, stop: () => killProcessGroup(child.pid) };
}

/** Claude's exit semantics for a hook that ran to its end. */
function hookExitResult(
  command: string,
  code: number | null,
  stdout: string,
  stdoutCut: boolean,
  stderr: string
): HookRunResult {
  if (code === 2) {
    return {
      blocked: true,
      reason: stderr.trim() || stdout.trim() || "Hook blocked the action"
    };
  }
  if (code !== null && COMMAND_NOT_RUN_EXIT_CODES.has(code)) {
    const why = `exit ${code}, ${code === 127 ? "command not found" : "not executable"}`;
    const notRun = describeNotRun(command, stderr.trim() ? `${why}: ${stderr.trim()}` : why);
    return { blocked: false, systemMessage: notRun, notRun: [notRun] };
  }
  if (code !== 0) {
    const detail = stderr.trim() || `Hook exited with code ${code}`;
    const notRun = describeNotRun(
      command,
      code === null ? "killed by a signal" : `exit ${code}: ${detail}`
    );
    return { blocked: false, systemMessage: detail, notRun: [notRun] };
  }
  return parseHookOutputOrCut(command, stdout, stdoutCut);
}

export async function runCommandHook(
  hook: MokunCommandHook,
  workspaceRoot: string,
  input: Record<string, unknown>,
  mode: HookSpawnMode,
  signal?: AbortSignal
): Promise<HookRunResult> {
  const stdin = JSON.stringify(input);
  const timeoutMs = Math.max(100, Math.min(hook.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS));
  let spawned: HookChild;
  try {
    const event = typeof input.hook_event_name === "string" ? input.hook_event_name : "";
    spawned = spawnHookChild(hook, workspaceRoot, event, mode);
  } catch (error) {
    if (mode !== "skill-sandbox") throw error;
    // The sandbox is required but unavailable: like `shell_exec`, nothing runs
    // unsandboxed — and it is never silent.
    const notRun = describeNotRun(hook.command, unknownErrorMessage(error));
    return { blocked: false, systemMessage: notRun, notRun: [notRun] };
  }
  const { child, stop } = spawned;
  return new Promise((resolve) => {
    let stdout = "";
    let stdoutCut = false;
    let stderr = "";
    const timer = setTimeout(() => {
      stop();
      const notRun = describeNotRun(hook.command, `timed out after ${timeoutMs}ms`);
      resolve({
        blocked: false,
        systemMessage: `Hook timed out after ${timeoutMs}ms`,
        notRun: [notRun]
      });
    }, timeoutMs);
    // The run was stopped: nobody waits for this answer any more.
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop, { once: true });
    const settled = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    };

    // A decision is JSON from the start of stdout: keep the head, so a long
    // reason cannot push the verdict out of the buffer.
    child.stdout.on("data", (chunk) => {
      const room = MAX_OUTPUT_CHARS - stdout.length;
      const text = String(chunk);
      stdout += text.slice(0, Math.max(0, room));
      if (text.length > room) stdoutCut = true;
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + String(chunk)).slice(-MAX_OUTPUT_CHARS);
    });
    child.on("error", (error) => {
      settled();
      const notRun = describeNotRun(hook.command, error.message);
      resolve({ blocked: false, systemMessage: notRun, notRun: [notRun] });
    });
    child.on("close", (code) => {
      settled();
      resolve(hookExitResult(hook.command, code, stdout, stdoutCut, stderr));
    });
    childInput(child, "hook-command").end(stdin);
  });
}

const MAX_NOT_RUN_COMMAND_CHARS = 160; // @provenance cap
const MAX_NOT_RUN_REASON_CHARS = 400; // @provenance cap

function describeNotRun(command: string, reason: string): string {
  const shown =
    command.length > MAX_NOT_RUN_COMMAND_CHARS
      ? `${command.slice(0, MAX_NOT_RUN_COMMAND_CHARS)}…`
      : command;
  const why = reason.replace(/\s+/g, " ").slice(0, MAX_NOT_RUN_REASON_CHARS);
  return `Hook could not run (${why}): ${shown}`;
}

export function appendNotRun(output: string, notRun: readonly string[] | undefined): string {
  const block = formatHooksNotRun(notRun);
  return block ? `${output}\n\n${block}` : output;
}

function asText(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** JSON output that was cut off has lost its decision: say so instead of reading a prefix. */
function parseHookOutputOrCut(command: string, stdout: string, cut: boolean): HookRunResult {
  const trimmed = stdout.trim();
  if (cut && (trimmed.startsWith("{") || trimmed.startsWith("["))) {
    const notRun = describeNotRun(
      command,
      `output over ${MAX_OUTPUT_CHARS} characters was cut off before its decision could be read`
    );
    return { blocked: false, notRun: [notRun] };
  }
  return parseHookOutput(stdout);
}

function parseHookOutput(stdout: string): HookRunResult {
  const trimmed = stdout.trim();
  if (!trimmed) return { blocked: false };
  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return { blocked: false, additionalContext: trimmed };
  }
  const parsed = asRecord(raw);
  if (!parsed) return { blocked: false, additionalContext: trimmed };
  const specific = asRecord(parsed.hookSpecificOutput) ?? {};
  const decision = parsed.decision ?? specific.decision;
  const permissionDecision = specific.permissionDecision ?? parsed.permissionDecision;
  if (decision === "block" || permissionDecision === "deny") {
    return {
      blocked: true,
      reason:
        asText(parsed.reason) ??
        asText(specific.reason) ??
        asText(specific.permissionDecisionReason) ??
        "Hook blocked the action"
    };
  }
  const updatedInput = asRecord(specific.updatedInput ?? parsed.updatedInput);
  const additionalContext = asText(specific.additionalContext ?? parsed.additionalContext);
  const systemMessage = asText(parsed.systemMessage);
  const askReason = asText(specific.permissionDecisionReason) ?? asText(parsed.reason) ?? "";
  return {
    blocked: false,
    ...(additionalContext ? { additionalContext } : {}),
    ...(systemMessage ? { systemMessage } : {}),
    ...(permissionDecision === "allow" || decision === "approve" ? { allow: true } : {}),
    ...(permissionDecision === "ask" ? { ask: askReason } : {}),
    ...(updatedInput ? { updatedInput } : {})
  };
}
