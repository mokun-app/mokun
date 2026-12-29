import { UNAVAILABLE } from "../types.js";
import { defineContextSource } from "../source.js";
import type { AmbientInputStore, ContextEpochEnvInput } from "../ambient-inputs.js";

export const MOKUN_ENV_KEY = "mokun/env";

export type EnvSourceValue = ContextEpochEnvInput;

function renderEnvBlock(value: EnvSourceValue): string {
  const head = value.surface === "chat" ? "[CHAT STORAGE]" : "[WORKSPACE FACTS]";
  return `${head}\n${value.workspaceSummary}`;
}

/**
 * Update notice for a changed workspace block. AGENTS.md KV rule: large derived
 * blocks are written once and updated BY DELTA, never re-served. The summary
 * carries document excerpts and artifact listings, so re-appending the whole
 * block for a one-line change bloats history. A line delta is sent when it is
 * clearly smaller; a surface switch or a near-total rewrite re-serves the block.
 */
export function renderEnvUpdate(previous: EnvSourceValue, current: EnvSourceValue): string {
  const where = current.surface === "chat" ? "chat storage" : "workspace";
  const full = `Workspace context updated — the current ${where} block follows and supersedes any earlier copy:\n\n${renderEnvBlock(current)}`;
  if (previous.surface !== current.surface) return full;
  const before = previous.workspaceSummary.split("\n");
  const after = current.workspaceSummary.split("\n");
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  const removed = before.filter((line) => line.trim() && !afterSet.has(line));
  const added = after.filter((line) => line.trim() && !beforeSet.has(line));
  if (removed.length === 0 && added.length === 0) return full;
  const delta = [
    `Workspace context changed — apply this delta to the last ${where} block:`,
    ...(removed.length > 0 ? ["Removed:", ...removed.map((line) => `- ${line}`)] : []),
    ...(added.length > 0 ? ["Added:", ...added.map((line) => `+ ${line}`)] : [])
  ].join("\n");
  return delta.length * 2 < full.length ? delta : full;
}

export function createEnvContextSource(store: AmbientInputStore) {
  return defineContextSource<EnvSourceValue>({
    key: MOKUN_ENV_KEY,
    required: true,
    // The project's name, path and tree differ between chats, and a template that
    // renders the tools after the system prompt would read them all again behind it.
    placement: "chat",
    serialize: (value) => ({
      workspaceSummary: value.workspaceSummary,
      cwd: value.cwd,
      surface: value.surface
    }),
    deserialize: (json) => json as EnvSourceValue,
    load: () => {
      const env = store.get().env;
      return env ?? UNAVAILABLE;
    },
    renderBaseline: renderEnvBlock,
    renderUpdate: renderEnvUpdate
  });
}
