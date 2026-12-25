/**
 * Reading a hooks file (`.mokun/hooks.json`) into the shape the runner enforces.
 */

import { asRecord } from "../utils/unknown-record.js";
import type { MokunCommandHook, MokunProjectHooksConfig } from "./hook-config-types.js";

export const MOKUN_HOOK_EVENTS = [
  "SessionStart",
  "UserPromptSubmit",
  "PreToolUse",
  "PostToolUse",
  "PostToolUseFailure",
  "PostToolBatch",
  "Stop",
  "SubagentStop",
  "PreCompact",
  "Notification",
  "SessionEnd"
] as const;

export type MokunHookEvent = (typeof MOKUN_HOOK_EVENTS)[number];

function normalizeCommandHook(value: unknown): MokunCommandHook | undefined {
  const hook = asRecord(value);
  if (hook?.type !== "command" || typeof hook.command !== "string") return undefined;
  const timeoutMs = hook.timeoutMs;
  return {
    type: "command",
    command: hook.command,
    ...(typeof timeoutMs === "number" && Number.isFinite(timeoutMs) ? { timeoutMs } : {}),
    ...(hook.failClosed === true ? { failClosed: true } : {})
  };
}

export function normalizeHooksConfig(value: unknown): MokunProjectHooksConfig {
  const root = asRecord(value) ?? {};
  const hooks: MokunProjectHooksConfig["hooks"] = {};
  for (const [event, groups] of Object.entries(asRecord(root.hooks) ?? {})) {
    if (!Array.isArray(groups)) continue;
    hooks[event as MokunHookEvent] = groups
      .map(asRecord)
      .filter((group): group is Record<string, unknown> => group !== undefined)
      .map((group) => ({
        ...(typeof group.matcher === "string" ? { matcher: group.matcher } : {}),
        hooks: (Array.isArray(group.hooks) ? (group.hooks as unknown[]) : [])
          .map(normalizeCommandHook)
          .filter((hook): hook is MokunCommandHook => hook !== undefined)
      }))
      .filter((group) => group.hooks.length > 0);
  }
  // Only `enabled` + `hooks` are read. Skill-hook consent is never a repo file:
  // a legacy `trustedSkillHooks` key is ignored and dropped on save.
  return { enabled: root["enabled"] !== false, hooks };
}
