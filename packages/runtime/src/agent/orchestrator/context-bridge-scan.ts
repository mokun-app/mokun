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
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import { isToolResultFailure } from "../../tools/tool-result/tool-result-outcome.js";
import { extractCallTargetPaths } from "../../tools/tool-effects-read-targets.js";
import { COMPOSER_COMMAND_SENTINEL } from "../commands.js";
import { isConfigKeysBullet } from "./context-bridge-config-keys.js";
import {
  bridgeMessageText,
  callFor,
  isUntrustedBridgeSource,
  toolNameFor,
  sanitizeBridgeFact
} from "./context-bridge-source.js";
import { noteCallOutcome, type UserWords } from "./context-bridge-outcomes.js";

const PATH_RE =
  /(?:^|[\s`"'(])((?:\.\/)?(?:[\p{L}\p{N}_.-]+\/)+[\p{L}\p{N}_.-]+\.[\p{L}\p{N}]{1,12}|\.mokun\/[\p{L}\p{N}_./-]+)(?=[\s`"''),:]|$)/gu;

const ERROR_RE =
  /\b(?:Error|TypeError|SyntaxError|ParseError|ReferenceError|ENOENT|EACCES|FAILED|assert|AssertionError)[:\s][^\n]{8,160}/gi;

/** Sections of an earlier bridge carried into the next one (newer facts first). */
interface CarriedBridgeSections {
  constraints: string[];
  done: string[];
  inProgress: string[];
  blocked: string[];
  decisions: string[];
  nextSteps: string[];
  criticalFacts: string[];
  files: string[];
}

const CARRIED_SECTION_KEYS: ReadonlyArray<[RegExp, keyof CarriedBridgeSections]> = [
  [/^constraints\s*&\s*preferences$/i, "constraints"],
  [/^user words \(verbatim\)$/i, "constraints"],
  [/^done$/i, "done"],
  [/^in progress$/i, "inProgress"],
  [/^blocked$/i, "blocked"],
  [/^key decisions$/i, "decisions"],
  [/^next steps$/i, "nextSteps"],
  [/^critical context$/i, "criticalFacts"],
  [/^relevant files$/i, "files"],
  [/^fidelity anchors \(deterministic\)$/i, "files"]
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
    criticalFacts: [],
    files: []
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
    out[current].push(value.slice(0, current === "constraints" ? CARRIED_WORDS_CHARS : 180));
  }
  return out;
}

/** The user's words with their outcome behind them stay whole. @provenance cap */
const CARRIED_WORDS_CHARS = 400;

/** What one pass over the compacted region collects before it is capped and merged. */
export interface RegionScan {
  files: Set<string>;
  errors: Set<string>;
  userWords: UserWords[];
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
    const carried = extractCarriedBridgeSections(bridgeText);
    scan.carried.push(carried);
    for (const file of pathsIn(carried.files.join("\n"))) scan.files.add(file);
  }
}

/** The files a call names, and the command of a shell call so that a failed result can name it. */
function noteCalls(
  scan: RegionScan,
  shellCommands: Map<string, string>,
  message: ProviderMessage
): void {
  if (message.role !== "assistant") return;
  for (const call of message.tool_calls ?? []) {
    const callName = call.function?.name;
    if (!callName) continue;
    // Tolerant parser (stringified/garbled args → {}); unparseable shell args stay unlabeled.
    const args = parseNormalizedToolArguments(call.function?.arguments || "{}");
    for (const file of extractCallTargetPaths(callName, args)) scan.files.add(file);
    if (callName !== "shell_exec" && callName !== "shell_start") continue;
    if (!call.id) continue;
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
  if (failed) {
    for (const match of text.matchAll(ERROR_RE)) scan.errors.add(match[0].trim().slice(0, 180));
  }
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

/**
 * Paths a text names. Read from the user's text and a bridge's own list only:
 * in output and code, `HTTP/1.1` and a diff's `a/file.ts` look the same.
 */
function pathsIn(text: string): string[] {
  return [...text.matchAll(PATH_RE)]
    .map((match) => match[1]?.trim() ?? "")
    .filter((found) => found !== "" && found.length < 200);
}

function scanTrustedMessage(
  scan: RegionScan,
  shellCommands: ReadonlyMap<string, string>,
  message: ProviderMessage,
  text: string,
  region: readonly ProviderMessage[]
): void {
  if (message.role === "user") {
    // The block a slash command puts before the user's message is Mokun's text.
    if (text.trimStart().startsWith(COMPOSER_COMMAND_SENTINEL)) return;
    for (const file of pathsIn(text)) scan.files.add(file);
    const flat = text.replace(/\s+/g, " ").trim();
    const words = flat.slice(0, latinEquivalentCutIndex(flat, 160));
    if (words) scan.userWords.push({ words, calls: 0, changed: new Set() });
  }
  if (message.role === "tool") scanToolResult(scan, shellCommands, message, text, region);
}

export function scanBridgeRegion(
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
    noteCalls(scan, shellCommands, message);
    const text = messageContentText(message.content);
    if (message.role === "tool") {
      const call = callFor(messages, message.tool_call_id);
      const failed = toolResultFailed(call?.name ?? "tool", text);
      noteCallOutcome(scan.userWords.at(-1), call, text, failed);
    }
    if (!text) continue;
    if (isUntrustedBridgeSource(message, text, messages)) {
      scanUntrustedMessage(scan, message, text, messages);
      continue;
    }
    scanTrustedMessage(scan, shellCommands, message, bridgeMessageText(message), messages);
  }
  return scan;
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
