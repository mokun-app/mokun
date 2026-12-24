/**
 * Spawn plan for SKILL hook commands (groups tagged `skillTrust`).
 *
 * A skill hook runs with the workspace as its cwd, so `npm test`, `git`,
 * `make` and friends execute code the model can modify. Run on the host, that
 * turns the model's sandboxed shell into host execution. So a skill hook goes
 * through the very plan the agent's own shell commands use
 * (`resolveShellSpawnPlan`: same runtime sandbox config, same writable roots,
 * same network policy, same IPC-secret deny) with the same child environment
 * (`buildUserToolEnv`: login-shell env minus credential-shaped keys). A skill
 * hook can therefore never do more than `shell_exec` could:
 *  - sandbox on (Seatbelt / bwrap): writes only to the workspace, temp,
 *    toolchain caches and skill-state; the snapshot under
 *    `~/.mokun/skill-hook-snapshots` stays readable (reads are broad) and not
 *    writable;
 *  - sandbox off (the user's global setting) or `prefer` without a helper:
 *    passthrough, exactly like the model's own shell in that state;
 *  - `require` without a helper: the plan throws and the hook does not run
 *    (the runner reports it as not run), as `shell_exec` refuses to spawn;
 *  - Windows `srt-win`: the helper's session policy applies; it takes no
 *    per-spawn writable roots or read deny.
 * Never escalates: there is no per-spawn "leave the sandbox" for hooks.
 *
 * Project hooks from `.mokun/hooks.json` do not come here — they keep their
 * own consent and spawn path (`project-hooks.ts`).
 */

import path from "node:path";

import { phrase, renderBasePhrase } from "../agent/presentation/display-catalog/render-phrase.js";
import type { StepProseKey } from "../agent/presentation/display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import { ensureSkillStateChild } from "../skills/skill-paths.js";
import { buildUserToolEnv } from "../platform/user-tool-env.js";
import {
  getShellSandboxRuntimeConfig,
  isOsShellSandboxActive,
  isWindows,
  resolveShellSpawnPlan,
  type ShellSpawnPlan
} from "../tools/shell-sandbox/index.js";

/**
 * Hook commands are Claude Code format, written for `/bin/sh -c` (what the
 * unsandboxed runner used, and still uses for project hooks). Passing it as the
 * direct argv keeps those semantics inside the sandbox wrapper, including the
 * 126/127 "could not run" exit codes.
 */
const POSIX_HOOK_SHELL = "/bin/sh";

export interface SkillHookSpawnInput {
  command: string;
  workspaceRoot: string;
  /** Hook event name, exported as `MOKUN_HOOK_EVENT`. */
  event: string;
  /** Skill group env (`CLAUDE_SKILL_DIR` / `CLAUDE_PLUGIN_ROOT` / `MOKUN_SKILL_ROOT` → snapshot). */
  hookEnv?: Record<string, string> | undefined;
}

/** Variables every hook command gets (project and skill hooks alike). */
export function hookRunEnv(workspaceRoot: string, event: string): Record<string, string> {
  return {
    MOKUN_PROJECT_DIR: workspaceRoot,
    CLAUDE_PROJECT_DIR: workspaceRoot,
    MOKUN_HOOK_EVENT: event
  };
}

/** Throws when the sandbox is required but unavailable (same as `shell_exec`). */
export function resolveSkillHookSpawnPlan(input: SkillHookSpawnInput): ShellSpawnPlan {
  const env = buildUserToolEnv({
    ...input.hookEnv,
    ...hookRunEnv(input.workspaceRoot, input.event)
  });
  const declaredState = input.hookEnv?.CLAUDE_PLUGIN_DATA;
  const stateDir = declaredState ? ensureSkillStateChild(declaredState) : null;
  return resolveShellSpawnPlan({
    command: input.command,
    workspaceRoot: input.workspaceRoot,
    env,
    wrapCommand: (command) => command,
    transport: "pipe",
    // The approved package copy lives in Mokun's config dir, which may sit
    // under the sandbox's private /tmp; the hook reads it but never writes it.
    extraReadOnlyPaths: [...new Set(Object.values(input.hookEnv ?? {}))].filter((p) =>
      path.isAbsolute(p)
    ),
    // A skill hook may write its own state dir, nothing else under skill-state.
    ...(stateDir ? { extraWritablePaths: [stateDir] } : {}),
    // Windows has no /bin/sh: the agent shell, as `shell_exec` uses there.
    ...(process.platform === "win32" ? {} : { directArgv: [POSIX_HOOK_SHELL, "-c", input.command] })
  });
}

/** Where skill hooks run right now — the same state `shell_exec` spawns in. */
export type SkillHookContainment =
  | "sandboxed"
  | "sandboxed-session-policy"
  | "sandbox-off"
  | "no-sandbox-helper"
  | "sandbox-required-unavailable";

export function resolveSkillHookContainment(): SkillHookContainment {
  const { mode } = getShellSandboxRuntimeConfig();
  if (mode === "off") return "sandbox-off";
  if (!isOsShellSandboxActive()) {
    return mode === "require" ? "sandbox-required-unavailable" : "no-sandbox-helper";
  }
  return isWindows() ? "sandboxed-session-policy" : "sandboxed";
}

const CONTAINMENT_KEYS = {
  sandboxed: "ask.skill_hook.containment.sandboxed",
  "sandboxed-session-policy": "ask.skill_hook.containment.sandboxed_session_policy",
  "sandbox-off": "ask.skill_hook.containment.sandbox_off",
  "no-sandbox-helper": "ask.skill_hook.containment.no_sandbox_helper",
  "sandbox-required-unavailable": "ask.skill_hook.containment.sandbox_required_unavailable"
} as const satisfies Record<SkillHookContainment, StepProseKey>;

/** The consent question's containment sentence as a catalog phrase. */
export function skillHookContainmentPhrase(containment: SkillHookContainment): DisplayPhrase {
  return phrase(CONTAINMENT_KEYS[containment]);
}

/**
 * One sentence on how skill hooks are contained, for the consent question
 * (`audience: "user"`) and the skill section's notice (`audience: "model"`).
 */
export function describeSkillHookContainment(
  containment: SkillHookContainment,
  audience: "user" | "model"
): string {
  if (audience === "user") return renderBasePhrase(skillHookContainmentPhrase(containment));
  const agentShell = "your shell commands";
  const permissions = "the user's permissions";
  switch (containment) {
    case "sandboxed":
      return `They run inside the same sandbox as ${agentShell}: they can write only where those can (the project, temp and toolchain caches, the skill's state folder), never to Mokun's copy of the package, and get the same network access and environment.`;
    case "sandboxed-session-policy":
      return `They run inside the same sandbox as ${agentShell}; on Windows that sandbox (srt-win) applies only its session policy — no per-command write limits and no per-command hiding of Mokun's own files.`;
    case "sandbox-off":
      return `The shell sandbox is off in Mokun's settings, so they run like ${agentShell}: unsandboxed, with ${permissions}.`;
    case "no-sandbox-helper":
      return `No OS sandbox is available on this computer, so they run like ${agentShell}: unsandboxed, with ${permissions}.`;
    case "sandbox-required-unavailable":
      return `The shell sandbox is required but unavailable on this computer, so they do not run (nor do ${agentShell}).`;
  }
}
