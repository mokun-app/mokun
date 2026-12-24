import {
  handlerForSelector,
  resolveFrontdoorName,
  type FrontdoorSelector
} from "../tool-selectors.js";

/** Canonical shell_task actions and their existing handler owners. */
export const SHELL_TASK_ACTION_HANDLERS: Readonly<Record<string, string>> = {
  read: "shell_read",
  wait: "shell_wait",
  stdin: "shell_stdin",
  kill: "shell_kill",
  list: "shell_list"
};

export const SHELL_TASK_FRONTDOOR: FrontdoorSelector = {
  tool: "shell_task",
  keys: ["action"],
  handlers: SHELL_TASK_ACTION_HANDLERS
};

/** Resolve a validated canonical action to its legacy execution handler. */
export function resolveShellTaskHandlerName(action: unknown): string | undefined {
  return handlerForSelector(SHELL_TASK_ACTION_HANDLERS, action);
}

/**
 * The lifecycle handler a call actually runs: `shell_task` resolves through its
 * `action` (read → `shell_read`, …); every other name — including the legacy
 * lifecycle names — is its own handler. Every name-keyed shell lifecycle check
 * (budget neutrality, parallel safety, effect attachment, runtime evidence)
 * goes through this so the canonical frontdoor and its legacy handlers are
 * classified identically.
 */
export function resolveEffectiveShellToolName(name: string, args: unknown): string {
  return resolveFrontdoorName(SHELL_TASK_FRONTDOOR, name, args);
}
