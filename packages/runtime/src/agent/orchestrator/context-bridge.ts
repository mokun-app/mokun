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
import {
  isDocumentContextPayload,
  parseDocumentContextIdentities
} from "../document-attachment-context.js";
import {
  extractShellResultExitCode,
  shellResultOutputText
} from "../../skills/skill-build-recovery.js";
import type { WorkplanStepProgress } from "../workplan/index.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isToolResultFailure } from "../../tools/tool-result/tool-result-outcome.js";
import {
  extractConfigKeyNames,
  isConfigKeysBullet,
  MAX_CONFIG_KEY_NAMES,
  parseConfigKeysBullets
} from "./context-bridge-config-keys.js";
import {
  bridgeMessageText,
  isOutsideTaskStart,
  isUntrustedBridgeSource,
  toolNameFor,
  sanitizeBridgeFact
} from "./context-bridge-source.js";
import { authoredOrOutsideStub } from "../provenance/user-authored-text.js";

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

const PATH_RE =
  /(?:^|[\s`"'(])((?:\.\/)?(?:[\p{L}\p{N}_.-]+\/)+[\p{L}\p{N}_.-]+\.[\p{L}\p{N}]{1,12}|\.mokun\/[\p{L}\p{N}_./-]+)(?=[\s`"''),:]|$)/gu;
const ERROR_RE =
  /\b(?:Error|TypeError|SyntaxError|ParseError|ReferenceError|ENOENT|EACCES|FAILED|assert|AssertionError)[:\s][^\n]{8,160}/gi;
/** Heading the deterministic bridge and the model reply both use for the goal. */
const BRIDGE_GOAL_SECTION_RE = /^#{2,3}\s*Goal\s*$/im;
const WORKPLAN_BLOCK_MARKER = "[WORKPLAN — HOST NORMALIZED]";

/**
 * Goal bullets of an existing bridge document, or an empty list.
 *
 * Each compaction summarizes a NEWER region than the last one, so after the
 * second compaction the region no longer contains the user's request — the goal
 * would silently degrade to "(unknown)" and the compacted history would have
 * forgotten what the task was.
 */
function extractBridgeGoalLines(text: string): string[] {
  const match = BRIDGE_GOAL_SECTION_RE.exec(text);
  if (!match || match.index === undefined) return [];
  const goals: string[] = [];
  for (const line of text.slice(match.index + match[0].length).split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith("#")) break;
    if (!trimmed.startsWith("- ")) break;
    const value = trimmed.slice(2).trim();
    if (value && value !== "(unknown)" && value !== "(none)") goals.push(value.slice(0, 200));
  }
  return goals;
}

/** Sections of an earlier bridge carried into the next one (newer facts first). */
interface CarriedBridgeSections {
  constraints: string[];
  done: string[];
  inProgress: string[];
  blocked: string[];
  decisions: string[];
  nextSteps: string[];
  criticalFacts: string[];
}

const CARRIED_SECTION_KEYS: ReadonlyArray<[RegExp, keyof CarriedBridgeSections]> = [
  [/^constraints\s*&\s*preferences$/i, "constraints"],
  [/^user words \(verbatim\)$/i, "constraints"],
  [/^done$/i, "done"],
  [/^in progress$/i, "inProgress"],
  [/^blocked$/i, "blocked"],
  [/^key decisions$/i, "decisions"],
  [/^next steps$/i, "nextSteps"],
  [/^critical context$/i, "criticalFacts"]
];

/**
 * Bullets of an earlier bridge's progress sections. Each compaction summarizes
 * a newer region, so without this the second bridge kept only the Goal and
 * forgot what was already done, decided and planned.
 */
export function extractCarriedBridgeSections(text: string): CarriedBridgeSections {
  const out: CarriedBridgeSections = {
    constraints: [],
    done: [],
    inProgress: [],
    blocked: [],
    decisions: [],
    nextSteps: [],
    criticalFacts: []
  };
  let current: keyof CarriedBridgeSections | null = null;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    const heading = /^#{2,3}\s*(.+?)\s*$/.exec(trimmed);
    if (heading) {
      const title = heading[1] ?? "";
      current = CARRIED_SECTION_KEYS.find(([re]) => re.test(title))?.[1] ?? null;
      continue;
    }
    if (!current || !trimmed.startsWith("- ")) continue;
    const value = trimmed.slice(2).trim();
    if (!value || value === "(none)" || value === "(unknown)") continue;
    if (current === "criticalFacts" && isConfigKeysBullet(value)) continue;
    out[current].push(value.slice(0, 180));
  }
  return out;
}

/** `Goal:` line of the harness workplan block, when one is in the anchors. */
function extractWorkplanGoal(text: string): string | undefined {
  if (!text.includes(WORKPLAN_BLOCK_MARKER)) return undefined;
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("Goal:")) {
      const value = trimmed.slice("Goal:".length).trim();
      if (value) return value.slice(0, 200);
    }
  }
  return undefined;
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

/** @provenance design */
const GOAL_TEXT_FLOOR = 20;

/** A user row as a goal line: its own words, or the outside-task stub when it started from a command or side task. */
function bridgeGoalText(message: ProviderMessage, raw: string): string {
  const text = authoredOrOutsideStub(raw, bridgeMessageText(message), GOAL_TEXT_FLOOR);
  if (latinEquivalentLength(text) <= GOAL_TEXT_FLOOR) return "";
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.slice(0, latinEquivalentCutIndex(flat, 200));
}

/**
 * Goal bullets in region order: the compacted region's own user request, the
 * previous bridge (KEEP_INITIAL is zero, so after the first compaction the
 * earlier bridge is itself part of the region), a retained earlier bridge, the
 * harness workplan goal, then the oldest surviving user request.
 */
function resolveBridgeGoals(
  messages: readonly ProviderMessage[],
  goalAnchors: readonly ProviderMessage[] | undefined
): string[] {
  const goals: string[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const raw = messageContentText(message.content);
    if (!raw) continue;
    if (!isOutsideTaskStart(message, raw) && isUntrustedBridgeSource(message, raw, messages)) {
      continue;
    }
    const text = bridgeGoalText(message, raw);
    if (goals.length < 3 && text !== "") goals.push(text);
  }
  if (goals.length === 0) {
    for (const message of messages) {
      if (message.role !== "system") continue;
      const text = messageContentText(message.content);
      if (!text.includes("## INTERMEDIATE CONTEXT BRIDGE")) continue;
      goals.push(...extractBridgeGoalLines(text));
      if (goals.length > 0) break;
    }
  }
  if (goals.length === 0) {
    for (const anchor of goalAnchors ?? []) {
      const text = messageContentText(anchor.content);
      if (!text) continue;
      goals.push(...extractBridgeGoalLines(text));
      if (goals.length > 0) break;
    }
  }
  if (goals.length === 0) {
    for (const anchor of goalAnchors ?? []) {
      const workplanGoal = extractWorkplanGoal(messageContentText(anchor.content));
      if (workplanGoal) {
        goals.push(workplanGoal);
        break;
      }
    }
  }
  if (goals.length === 0) {
    for (const anchor of goalAnchors ?? []) {
      if (anchor.role !== "user") continue;
      const text = bridgeGoalText(anchor, messageContentText(anchor.content));
      if (text !== "") {
        goals.push(text);
        break;
      }
    }
  }
  return goals;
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

/** What one pass over the compacted region collects before it is capped and merged. */
interface RegionScan {
  files: Set<string>;
  errors: Set<string>;
  userWords: string[];
  toolReceipts: string[];
  attachmentFacts: string[];
  carried: CarriedBridgeSections[];
}

/** Tool receipts keep the newest 40. */
function pushToolReceipt(receipts: string[], receipt: string): void {
  receipts.push(receipt);
  if (receipts.length > 40) receipts.shift();
}

/** An earlier bridge inside the region donates its progress sections. */
function noteCarriedBridge(scan: RegionScan, message: ProviderMessage): void {
  if (message.role !== "system") return;
  const bridgeText = messageContentText(message.content);
  if (bridgeText.includes("## INTERMEDIATE CONTEXT BRIDGE")) {
    scan.carried.push(extractCarriedBridgeSections(bridgeText));
  }
}

/** Remember the shell command of each call so a failed result can name it. */
function noteShellCommands(shellCommands: Map<string, string>, message: ProviderMessage): void {
  if (message.role !== "assistant") return;
  for (const call of message.tool_calls ?? []) {
    const callName = call.function?.name;
    if (callName !== "shell_exec" && callName !== "shell_start") continue;
    if (!call.id) continue;
    // Tolerant parser (stringified/garbled args → {}); unparseable shell args stay unlabeled.
    const args = parseNormalizedToolArguments(call.function?.arguments || "{}");
    if (typeof args.command === "string" && args.command.trim()) {
      shellCommands.set(call.id, args.command.replace(/\s+/g, " ").trim());
    }
  }
}

/**
 * Attachment bodies, synthetic vision turns, other sessions' messages and
 * untrusted-origin tool results ride user/tool priority but carry untrusted content: they may
 * never become goals, constraints, errors or paths in a system-priority
 * bridge. Attachments keep only their identity (name → path).
 */
function scanUntrustedMessage(
  scan: RegionScan,
  message: ProviderMessage,
  text: string,
  region: readonly ProviderMessage[]
): void {
  if (isDocumentContextPayload(text)) {
    for (const doc of parseDocumentContextIdentities(text)) {
      const name = sanitizeBridgeFact(doc.filename ?? doc.path ?? "attachment");
      scan.attachmentFacts.push(
        doc.path
          ? `Attachment ${name} → path=${sanitizeBridgeFact(doc.path)}`
          : `Attachment ${name}`
      );
    }
  }
  if (message.role === "tool") {
    const name = toolNameFor(message, region) ?? "tool";
    pushToolReceipt(scan.toolReceipts, `${toolResultFailed(name, text) ? "fail" : "ok"}:${name}`);
  }
}

function scanToolResult(
  scan: RegionScan,
  shellCommands: ReadonlyMap<string, string>,
  message: ProviderMessage,
  text: string,
  region: readonly ProviderMessage[]
): void {
  const name = toolNameFor(message, region) ?? "tool";
  const failed = toolResultFailed(name, text);
  if ((name === "shell_exec" || name === "shell_start") && failed) {
    const command = message.tool_call_id ? shellCommands.get(message.tool_call_id) : undefined;
    const commandBit = command ? `: ${command.slice(0, 120)}` : "";
    pushToolReceipt(scan.toolReceipts, `fail:${name}${commandBit}`);
    const outputLine = shellResultOutputText(text)
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0);
    if (outputLine) scan.errors.add(outputLine.slice(0, 180));
  } else {
    pushToolReceipt(scan.toolReceipts, `${failed ? "fail" : "ok"}:${name}`);
  }
}

function scanTrustedMessage(
  scan: RegionScan,
  shellCommands: ReadonlyMap<string, string>,
  message: ProviderMessage,
  text: string,
  region: readonly ProviderMessage[]
): void {
  for (const match of text.matchAll(PATH_RE)) {
    const p = match[1]?.trim();
    if (p && p.length < 200) scan.files.add(p);
  }
  for (const match of text.matchAll(ERROR_RE)) {
    const e = match[0]?.trim();
    if (e) scan.errors.add(e.slice(0, 180));
  }
  if (message.role === "user") {
    const flat = text.replace(/\s+/g, " ").trim();
    const words = flat.slice(0, latinEquivalentCutIndex(flat, 160));
    if (words) scan.userWords.push(words);
  }
  if (message.role === "tool") scanToolResult(scan, shellCommands, message, text, region);
}

function scanBridgeRegion(
  messages: readonly ProviderMessage[],
  changedFiles: readonly string[]
): RegionScan {
  const scan: RegionScan = {
    files: new Set<string>(changedFiles),
    errors: new Set<string>(),
    userWords: [],
    toolReceipts: [],
    attachmentFacts: [],
    carried: []
  };
  const shellCommands = new Map<string, string>();
  for (const message of messages) {
    noteCarriedBridge(scan, message);
    noteShellCommands(shellCommands, message);
    const text = messageContentText(message.content);
    if (!text) continue;
    if (isUntrustedBridgeSource(message, text, messages)) {
      scanUntrustedMessage(scan, message, text, messages);
      continue;
    }
    scanTrustedMessage(scan, shellCommands, message, bridgeMessageText(message), messages);
  }
  return scan;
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

  for (const err of scan.errors) criticalFacts.push(err);

  for (const words of scan.userWords.reverse()) constraints.add(words);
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
    errors: uniqueCap([...scan.errors], 12),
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

/**
 * Whether a tool result reports failure — the shared outcome classifier plus a
 * shell exit code. Safe on untrusted output, whose text never enters the
 * bridge but whose outcome still does.
 */
function toolResultFailed(name: string, text: string): boolean {
  const exitCode =
    name === "shell_exec" || name === "shell_start" ? extractShellResultExitCode(text) : null;
  return (exitCode !== null && exitCode !== 0) || isToolResultFailure(text, name);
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
