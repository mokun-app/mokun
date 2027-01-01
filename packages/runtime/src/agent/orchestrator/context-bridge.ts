/**
 * Deterministic Context Bridge construction for history compaction.
 *
 * Small local models are unreliable at summarizing task state. The bridge is
 * built primarily from structured extraction (paths, errors, user constraints,
 * tool receipts); the LLM only fills low-risk narrative gaps, and exact
 * identifiers from the source region must survive a fidelity check.
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { messageContentText } from "../../provider/openai-provider-types.js";
import type { WorkplanStepProgress } from "../workplan/index.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  extractConfigKeyNames,
  MAX_CONFIG_KEY_NAMES,
  parseConfigKeysBullets
} from "./context-bridge-config-keys.js";
import { bridgeMessageText, isUntrustedBridgeSource } from "./context-bridge-source.js";
import { wordsWithOutcome } from "./context-bridge-outcomes.js";
import { type RegionScan, scanBridgeRegion } from "./context-bridge-scan.js";
import { WORKPLAN_BLOCK_MARKER, resolveBridgeGoals } from "./context-bridge-goals.js";

export interface StructuredBridgeSeed {
  goals: string[];
  constraints: string[];
  done: string[];
  inProgress: string[];
  blocked: string[];
  decisions: string[];
  nextSteps: string[];
  criticalFacts: string[];
  files: string[];
  errors: string[];
  toolReceipts: string[];
  /** Config/env key NAMES the region touched — never the values. */
  envConfigNames: string[];
}

/**
 * Workplan block text from messages outside the compacted region.
 *
 * `extractStructuredBridgeSeed` takes a `workplanExcerpt` for Key Decisions
 * (layout, conventions, scope); the block is already in the request
 * (run-control tail), so reading it here costs nothing. Progress comes from
 * typed steps only, never from this text.
 */
export function extractWorkplanExcerpt(messages: readonly ProviderMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const text = messageContentText(messages[i]!.content);
    if (text.includes(WORKPLAN_BLOCK_MARKER)) return text;
  }
  return undefined;
}

/** `path` argument of a tool call, when it names one file. */
function toolCallPath(args: Record<string, unknown>): string | undefined {
  const value = args.path ?? args.file_path;
  return typeof value === "string" ? value : undefined;
}

/** Text of a file-read result plus its path, unwrapped from the JSON envelope. */
function toolResultFile(
  text: string,
  callPath: string | undefined
): { text: string; path: string | undefined } {
  if (text.trimStart().startsWith("{")) {
    try {
      const parsed = JSON.parse(text) as { path?: unknown; content?: unknown };
      if (typeof parsed.content === "string") {
        return {
          text: parsed.content,
          path: typeof parsed.path === "string" ? parsed.path : callPath
        };
      }
    } catch (error) {
      noteSuppressedError("context-bridge.toolResultFile", error, "probe");
    }
  }
  return { text, path: callPath };
}

/** Texts the model authored in one write call (content, new_string, edit(s)). */
function writtenConfigTexts(args: Record<string, unknown>): string[] {
  const edits = Array.isArray(args.edits) ? (args.edits as unknown[]) : [];
  const nested = [args.edit, ...edits].map((edit) =>
    typeof edit === "object" && edit !== null
      ? (edit as { new_string?: unknown }).new_string
      : undefined
  );
  return [args.content, args.new_string, ...nested].filter(
    (raw): raw is string => typeof raw === "string"
  );
}

/**
 * Config key NAMES the region authored, read or pasted — names only, never the
 * values (see `context-bridge-config-keys.ts`). Newest-first so the keys of the
 * most recent write or read win the cap; names an earlier bridge already
 * carried sit at the region's start, so they rank oldest and merge into this
 * one list instead of stacking a second rendered entry.
 */
function collectEnvConfigNames(messages: readonly ProviderMessage[]): string[] {
  const hits: string[] = [];
  const callPaths = new Map<string, string>();
  for (const message of messages) {
    if (message.role === "assistant") {
      // The model's own write args are the config it authored (a tool result
      // preview may truncate before the block that matters).
      for (const call of message.tool_calls ?? []) {
        const args = parseNormalizedToolArguments(call.function?.arguments || "{}");
        const callPath = toolCallPath(args);
        if (call.id && callPath) callPaths.set(call.id, callPath);
        for (const raw of writtenConfigTexts(args)) {
          hits.push(...extractConfigKeyNames(raw, callPath));
        }
      }
    }
    const raw = messageContentText(message.content);
    if (!raw || isUntrustedBridgeSource(message, raw, messages)) continue;
    const text = bridgeMessageText(message);
    hits.push(...parseConfigKeysBullets(text));
    const file = toolResultFile(
      text,
      message.tool_call_id ? callPaths.get(message.tool_call_id) : undefined
    );
    hits.push(...extractConfigKeyNames(file.text, file.path));
  }
  return uniqueCap(hits.reverse(), MAX_CONFIG_KEY_NAMES);
}

/** Progress arrays the typed workplan steps are absorbed into (mutated in place). */
interface WorkplanProgressArrays {
  done: string[];
  inProgress: string[];
  nextSteps: string[];
}

/**
 * Progress sections from the typed step statuses. The plan has no blocked
 * state, so Blocked comes only from earlier bridges; a step without a status
 * is unknown and stays out of every section.
 */
function absorbWorkplanSteps(
  arrays: WorkplanProgressArrays,
  steps: readonly WorkplanStepProgress[]
): void {
  for (const step of steps) {
    const mark = step.unverified ? " (not verified)" : "";
    const line = `${truncate(`\`${step.id}\` ${step.title}`.replace(/\s+/g, " "), 160, "")}${mark}`;
    if (step.status === "done") arrays.done.push(line);
    else if (step.status === "active") arrays.inProgress.push(line);
    else if (step.status === "pending") arrays.nextSteps.push(line);
  }
}

/**
 * The approach the workplan block records (layout, conventions, spec sources,
 * scope) as decisions. Section labels are the block renderer's own; step
 * statuses are never read from this text.
 */
function absorbWorkplanDecisions(decisions: string[], excerpt: string): void {
  let section: "layout" | "conventions" | "other" = "other";
  for (const line of excerpt.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed === WORKPLAN_BLOCK_MARKER) continue;
    if (/^intended layout:/i.test(trimmed)) {
      section = "layout";
      decisions.push(trimmed.slice(0, 160));
    } else if (/^conventions:/i.test(trimmed)) {
      section = "conventions";
      decisions.push(trimmed.slice(0, 160));
    } else if (/^(?:spec sources|active slice):/i.test(trimmed)) {
      section = "other";
      decisions.push(trimmed.slice(0, 160));
    } else if (/^(?:done when|allowed paths):/i.test(trimmed)) {
      decisions.push(trimmed.slice(0, 160));
    } else if (section !== "other" && trimmed.startsWith("- ")) {
      decisions.push(trimmed.slice(0, 160));
    }
  }
}

interface BridgeSeedOptions {
  /** Workplan block text: feeds Key Decisions only. */
  workplanExcerpt?: string;
  /** Typed step statuses: the only source of Done / In Progress / Next Steps. */
  workplanSteps?: readonly WorkplanStepProgress[];
  evidenceLines?: string[];
  changedFiles?: string[];
  /**
   * Messages OUTSIDE the compacted region that may still name the goal: the
   * retained head, a previous bridge, the workplan block. Used only when the
   * region itself carries no user request — never to override it.
   */
  goalAnchors?: readonly ProviderMessage[];
}

/** Cap and merge the region scan, the workplan excerpt and earlier bridges into the seed. */
function assembleBridgeSeed(
  scan: RegionScan,
  goals: string[],
  envConfigNames: string[],
  options: BridgeSeedOptions
): StructuredBridgeSeed {
  const constraints = new Set<string>();
  const done: string[] = [];
  const inProgress: string[] = [];
  const blocked: string[] = [];
  const decisions: string[] = [];
  const nextSteps: string[] = [];
  const criticalFacts: string[] = [];

  if (options.workplanExcerpt) absorbWorkplanDecisions(decisions, options.workplanExcerpt);
  if (options.workplanSteps) {
    absorbWorkplanSteps({ done, inProgress, nextSteps }, options.workplanSteps);
  }

  criticalFacts.push(...uniqueCap(scan.attachmentFacts, 6));
  for (const line of options.evidenceLines ?? []) {
    if (line.trim()) criticalFacts.push(line.trim().slice(0, 180));
  }

  // Newest first: an early error is the likeliest to be fixed by now.
  const errors = [...scan.errors].reverse();
  criticalFacts.push(...errors);

  for (const message of scan.userWords.reverse()) constraints.add(wordsWithOutcome(message));
  // Earlier bridges come after this region's own facts: newer state wins the caps.
  for (const previous of scan.carried.reverse()) {
    for (const c of previous.constraints) constraints.add(c);
    done.push(...previous.done);
    inProgress.push(...previous.inProgress);
    blocked.push(...previous.blocked);
    decisions.push(...previous.decisions);
    nextSteps.push(...previous.nextSteps);
    criticalFacts.push(...previous.criticalFacts);
  }

  return {
    goals: uniqueCap(goals, 3),
    constraints: uniqueCap([...constraints], 12),
    done: uniqueCap(done, 12),
    inProgress: uniqueCap(inProgress, 8),
    blocked: uniqueCap(blocked, 8),
    decisions: uniqueCap(decisions, 8),
    nextSteps: uniqueCap(nextSteps, 10),
    criticalFacts: uniqueCap(criticalFacts, 16),
    files: uniqueCap([...scan.files], 40),
    errors: uniqueCap(errors, 12),
    toolReceipts: uniqueCap(scan.toolReceipts, 30),
    envConfigNames
  };
}

export function extractStructuredBridgeSeed(
  messages: readonly ProviderMessage[],
  options: BridgeSeedOptions = {}
): StructuredBridgeSeed {
  const goals = resolveBridgeGoals(messages, options.goalAnchors);
  const envConfigNames = collectEnvConfigNames(messages);
  const scan = scanBridgeRegion(messages, options.changedFiles ?? []);
  return assembleBridgeSeed(scan, goals, envConfigNames, options);
}

function uniqueCap(items: string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const key = item.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
    if (out.length >= max) break;
  }
  return out;
}
