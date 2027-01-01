/**
 * One handler of a Claude Code hooks block, read into what Mokun can run — or
 * named as unsupported. A field that narrows or changes the command is never
 * ignored: a hook limited by `if` would otherwise run on everything.
 */

import { asRecord } from "../utils/unknown-record.js";

export interface ClaudeCommandHook {
  command: string;
  timeoutSec?: number;
  /** Claude does not wait for it and reads no answer. */
  async?: boolean;
  /** `onFailure: "block"`. */
  failClosed?: boolean;
}

export type ClaudeHookReading = { hook: ClaudeCommandHook } | { unsupported: string };

/** An argument as one shell word; only Claude's own `${CLAUDE_…}` placeholders stay open. */
function shellWord(value: string): string {
  return `"${value.replace(/["\\`]/g, "\\$&").replace(/\$(?!\{CLAUDE_)/g, "\\$")}"`;
}

/** Undefined when the value is no hook at all. */
export function readClaudeHook(value: unknown): ClaudeHookReading | undefined {
  const raw = asRecord(value);
  if (!raw || typeof raw.type !== "string") return undefined;
  if (raw.type !== "command") return { unsupported: raw.type };
  if (typeof raw.command !== "string" || !raw.command.trim()) return undefined;
  if (raw.if !== undefined) return { unsupported: "if" };
  if (raw.shell === "powershell") return { unsupported: "powershell" };
  const args = Array.isArray(raw.args)
    ? raw.args.filter((arg): arg is string => typeof arg === "string")
    : undefined;
  const timeout = raw.timeout;
  return {
    hook: {
      command: args ? [raw.command, ...args].map(shellWord).join(" ") : raw.command.trim(),
      ...(typeof timeout === "number" && Number.isFinite(timeout) && timeout > 0
        ? { timeoutSec: timeout }
        : {}),
      ...(raw.async === true ? { async: true } : {}),
      ...(raw.onFailure === "block" ? { failClosed: true } : {})
    }
  };
}
