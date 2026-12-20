/**
 * Lenient argument parsing for `spawn_subagent` and `subagent_task`.
 *
 * One parser per tool, shared by the spawn turn (parent brief) and the handler
 * (execution), so a brief is never dropped for args the handler still accepts.
 * Accepts Claude's Task vocabulary (`prompt` / `description` / `subagent_type`),
 * the `goal` / `coder` / `planner` spellings, and the near-JSON small
 * MoE models emit.
 */

import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import type { SubAgentType } from "../sub-agent/types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export interface SpawnSubAgentArgs {
  /** The full brief the sub-agent works from. */
  prompt: string;
  /** Short label for the GUI (falls back to the brief's first line). */
  description: string;
  agentType: SubAgentType;
  /** A raw `agent_type` that is not a built-in kind — a project agent definition name. */
  agentName?: string;
  background: boolean;
  ctxFiles: string[];
  /** The model id the caller asked for; absent = the chat's own. */
  model?: string;
  /** Which provider's listing of `model` (id or display name); absent = the rule's choice. */
  provider?: string;
}

export type SubAgentTaskAction = "message" | "wait" | "stop" | "list";

export interface SubAgentTaskArgs {
  action: SubAgentTaskAction;
  agentId?: string;
  message?: string;
  /** Unset = a resumed agent keeps the mode it last ran in. */
  background?: boolean;
}

const EXPLORE_ALIASES = new Set(["explore", "explorer", "plan", "planner", "review", "reviewer"]);

/** `explore` for read-only aliases, `general` for everything else. */
export function normalizeSubAgentType(raw: unknown): SubAgentType {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return EXPLORE_ALIASES.has(value) ? "explore" : "general";
}

function readObject(argumentsJson: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(argumentsJson) as unknown;
    if (typeof parsed === "string") return readObject(parsed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("sub-agent-tool-args.readObject", error, "probe");
    return null;
  }
}

function recoverField(argumentsJson: string, key: string): string | undefined {
  const match = argumentsJson.match(new RegExp(`"${key}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!match?.[1]) return undefined;
  try {
    return JSON.parse(`"${match[1]}"`) as string;
  } catch {
    return match[1];
  }
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function asBoolean(value: unknown): boolean {
  return value === true || value === "true";
}

function asStringList(value: unknown): string[] {
  const list = typeof value === "string" ? readObjectList(value) : value;
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
}

function readObjectList(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch (error) {
    noteSuppressedError("sub-agent-tool-args.readObjectList", error, "probe");
    return [];
  }
}

/** Null only when no brief can be recovered at all. */
export function parseSpawnSubAgentArgs(argumentsJson: string): SpawnSubAgentArgs | null {
  const parsed = readObject(argumentsJson);
  const field = (key: string): unknown => (parsed ? parsed[key] : recoverField(argumentsJson, key));
  const description = asString(field("description"));
  const prompt = asString(field("prompt")) ?? asString(field("goal")) ?? description;
  if (!prompt) return null;
  const rawType = field("agent_type") ?? field("subagent_type");
  const rawName = typeof rawType === "string" ? rawType.trim() : "";
  // Any other spelling may name a project agent; the handler falls back to
  // the alias reading (`normalizeSubAgentType`) when no definition matches.
  const builtIn = /^(?:explore|general)?$/i.test(rawName);
  const firstLine = prompt.split("\n")[0]!;
  const model = asString(field("model"));
  const provider = asString(field("provider"));
  return {
    prompt,
    description: description ?? firstLine.slice(0, latinEquivalentCutIndex(firstLine, 80)),
    agentType: normalizeSubAgentType(rawType),
    ...(builtIn ? {} : { agentName: rawName }),
    background: asBoolean(field("background") ?? field("run_in_background")),
    ctxFiles: parsed ? asStringList(parsed.ctx_files) : [],
    ...(model ? { model } : {}),
    ...(provider ? { provider } : {})
  };
}

const TASK_ACTIONS = new Set<SubAgentTaskAction>(["message", "wait", "stop", "list"]);

export function parseSubAgentTaskArgs(argumentsJson: string): SubAgentTaskArgs | { error: string } {
  const parsed = readObject(argumentsJson);
  const field = (key: string): unknown => (parsed ? parsed[key] : recoverField(argumentsJson, key));
  const rawAction = asString(field("action"))?.toLowerCase();
  const message = asString(field("message"));
  const action = (
    rawAction && TASK_ACTIONS.has(rawAction as SubAgentTaskAction)
      ? rawAction
      : message
        ? "message"
        : undefined
  ) as SubAgentTaskAction | undefined;
  if (!action) {
    return { error: 'subagent_task needs action "message", "wait", "stop" or "list".' };
  }
  const agentId = asString(field("agent_id")) ?? asString(field("to"));
  if (action === "message" && (!agentId || !message)) {
    return { error: 'subagent_task action "message" needs agent_id and message.' };
  }
  if (action === "stop" && !agentId) {
    return { error: 'subagent_task action "stop" needs agent_id.' };
  }
  const background = field("background");
  return {
    action,
    ...(agentId ? { agentId } : {}),
    ...(message ? { message } : {}),
    ...(background !== undefined ? { background: asBoolean(background) } : {})
  };
}
