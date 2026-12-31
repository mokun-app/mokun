/**
 * Ambient context of a running tool call: its cancellation and the live
 * context budget its result will be sized against.
 *
 * Ambient (AsyncLocalStorage) for the same reason as the progress scope
 * (`tool-progress.ts`): handlers are reached through shared executor closures,
 * and delegation (deep_research → page reads → digest side calls) must see the
 * call it runs for without every deps object carrying it. Outside a scope
 * (tests, headless helpers) nothing aborts and the budget is unknown.
 *
 * - Cancellation: the executor races every call against the run's abort
 *   signal, but the race only stops WAITING. A long-running handler kept
 *   searching, fetching and occupying the local model slot after Stop; it
 *   reads the signal here and stops its own work.
 * - Context budget: the history plane sizes tool results from the live
 *   prompt budget (`tool-result-budget.ts`). A handler that builds a large
 *   structured result (deep_research findings) sizes it from the same number
 *   instead of a fixed constant, so its own fair shares survive compaction.
 * - Observed results: what earlier tool calls of this conversation returned
 *   (web pages, connector/MCP results, reads), as the model saw them. A
 *   handler that checks data against its cited sources reads a URL's or a
 *   mail id's source text here — whatever tool produced it — instead of
 *   refetching or knowing the producer. Read lazily, never copied per call.
 *   The user's own messages ride along: a check that asks "did the user give
 *   this figure" reads them here.
 * - Outside content: whether a text repeats what this run took in from
 *   outside (a web page, a connector result, a foreign file), by the
 *   provenance plane's own test. A handler that keeps text beyond the chat
 *   records that with it.
 */

import { AsyncLocalStorage } from "node:async_hooks";
import { DEFAULT_MAX_CONTEXT_TOKENS } from "@mokun/core";
import type { ProviderToolCall } from "../contracts/provider-tool-call.js";

const signalScope = new AsyncLocalStorage<AbortSignal | undefined>();
const budgetScope = new AsyncLocalStorage<number | undefined>();

/** One earlier tool call of the conversation: its name, raw arguments and model-facing result. */
export interface ObservedToolResult {
  toolName: string;
  args: string;
  content: string;
}

/** What the user wrote in the conversation: their message texts, and whether any carried a non-text part (an image). */
export interface ObservedUserInput {
  texts: readonly string[];
  nonText: boolean;
}

/** The tool results of the conversation, with the user's own input riding along. */
export type ObservedResults = readonly ObservedToolResult[] & {
  readonly user?: ObservedUserInput;
};

const observedScope = new AsyncLocalStorage<(() => ObservedResults) | undefined>();
const outsideContentScope = new AsyncLocalStorage<(text: string) => boolean>();

/** Run a tool batch with the run's "does this text repeat outside content" test in scope. */
export function runWithOutsideContentCheck<T>(repeats: (text: string) => boolean, fn: () => T): T {
  return outsideContentScope.run(repeats, fn);
}

/** Whether `text` repeats content the running call's run took in from outside; false outside a run. */
export function textRepeatsOutsideContent(text: string): boolean {
  return outsideContentScope.getStore()?.(text) === true;
}

/**
 * Judges a redirect hop of a fetch the running call started: the refusal text
 * when the hop leaves what the call was admitted for, undefined to follow it.
 */
export type HopAdmission = (hopUrl: string) => string | undefined;

/** Outside a permission scope (tests, headless helpers) there is no rule to judge a hop against. */
export const ADMIT_EVERY_HOP: HopAdmission = () => undefined;

const hopScope = new AsyncLocalStorage<HopAdmission>();

/** Run a tool call with the admission its redirect hops are judged by. */
export function runWithHopAdmission<T>(admit: HopAdmission, fn: () => T): T {
  return hopScope.run(admit, fn);
}

/** The redirect admission of the running tool call. */
export function currentHopAdmission(): HopAdmission {
  return hopScope.getStore() ?? ADMIT_EVERY_HOP;
}
const refusalScope = new AsyncLocalStorage<HandlerRefusalProbe>();

/**
 * Whether the harness wrote the result of the running handler itself. Authorship
 * is a fact the producer states (`refuseAsHarness`), never something read back
 * from the result text, which a page, file or server can imitate.
 */
export interface HandlerRefusalProbe {
  refused: boolean;
  /** The result is the report of a program that ran to its own end (output and exit status). */
  programResult?: boolean;
  /** The program's own verdict on itself was failure (a non-zero exit that is not a normal answer). */
  programFailed?: boolean;
  /** A preview answered in the tool's place, as if the call had succeeded. */
  simulated?: boolean;
  /** The files a collection call resolved on the write plane, for the browser-rendered follow-up. */
  collectTargets?: CollectTargets;
  /** The workspace files a multi-file read or a static page check really opened; absent = the tool did not say. */
  openedFiles?: string[];
  /** The answer of a call whose work is done while its follow-up checks still run. */
  doneOutput?: () => string;
}

/** One write target the handler resolved: absolute path and its display form. */
export interface ResolvedWriteTarget {
  abs: string;
  rel: string;
}

/** The three files a `web_collect` call owns; the follow-up writes exactly these and nothing it resolves itself. */
export interface CollectTargets {
  output: ResolvedWriteTarget;
  summary: ResolvedWriteTarget;
  dynamicRaw: ResolvedWriteTarget;
}

/** Record the targets the running collection call resolved (grants and deliverable scope already applied). */
export function reportCollectTargets(targets: CollectTargets): void {
  const probe = refusalScope.getStore();
  if (probe) probe.collectTargets = targets;
}

/** Record the files the running call really opened (paths as the call named them). */
export function reportOpenedFiles(paths: readonly string[]): void {
  const probe = refusalScope.getStore();
  if (probe) probe.openedFiles = [...new Set(paths)];
}

/**
 * The running call has done its work; only checks of it follow. A stop from here
 * on answers with `output`: the change is on disk and is not reported as stopped.
 */
export function reportWorkDone(output: () => string): void {
  const probe = refusalScope.getStore();
  if (probe) probe.doneOutput = output;
}

/** Run a handler so a refusal it returns on the harness's behalf is recorded on `probe`. */
export function runWithHandlerRefusalProbe<T>(probe: HandlerRefusalProbe, fn: () => T): T {
  return refusalScope.run(probe, fn);
}

/**
 * Return `text` as the report of a program the call ran to its own end. What
 * the program printed or exited with is information for the model, not a
 * failure of the tool: the loop budgets read this fact, never the text.
 */
export function reportProgramResult(text: string, failed = false): string {
  const probe = refusalScope.getStore();
  if (probe) {
    probe.programResult = true;
    if (failed) probe.programFailed = true;
  }
  return text;
}

/**
 * Return `text` as the answer of a call that is previewed instead of run: it
 * counts as a success, unlike any other answer given in the tool's place.
 */
export function reportSimulatedResult(text: string): string {
  const probe = refusalScope.getStore();
  if (probe) probe.simulated = true;
  return text;
}

/**
 * Return `text` as a refusal the harness itself authored for this call (a
 * policy decided before anything ran). Outside an executor scope it only
 * returns the text.
 */
export function refuseAsHarness(text: string): string {
  const probe = refusalScope.getStore();
  if (probe) probe.refused = true;
  return text;
}

/** Bounds of {@link toolBudgetScale}: a tiny window still gets a usable result, a huge one no unbounded dump. */
const MIN_TOOL_BUDGET_SCALE = 0.15; // @provenance design
const MAX_TOOL_BUDGET_SCALE = 4; // @provenance design

/**
 * How a model-facing size limit scales with the live prompt budget: 1 at the
 * core default window, proportional around it, clamped to
 * [{@link MIN_TOOL_BUDGET_SCALE}, {@link MAX_TOOL_BUDGET_SCALE}]. Unknown budget → 1.
 */
export function toolBudgetScale(
  contextBudgetTokens: number | undefined = currentToolContextBudget()
): number {
  if (contextBudgetTokens === undefined || !Number.isFinite(contextBudgetTokens)) return 1;
  const budget = Math.max(1, Math.floor(contextBudgetTokens));
  return Math.min(
    MAX_TOOL_BUDGET_SCALE,
    Math.max(MIN_TOOL_BUDGET_SCALE, budget / DEFAULT_MAX_CONTEXT_TOKENS)
  );
}

/**
 * The most a larger window grows one tool result beyond its base limit. Decode speed falls with
 * the prompt, not with the window: on 1093 local turns it ran 83 tok/s below 25k prompt tokens,
 * 45 between 25k and 50k and ~25 above 50k. At 1.5 the largest result class (48k chars, about 12k
 * tokens) reaches 72k chars (about 18k tokens), so one result alone stays inside the first band;
 * the base limits are the floor and never shrink.
 * @provenance measured
 */
const MAX_TOOL_RESULT_SCALE = 1.5;

/** {@link toolBudgetScale} for what one tool result returns to the model: bounded above by the decode curve. */
export function toolResultScale(
  contextBudgetTokens: number | undefined = currentToolContextBudget()
): number {
  return Math.min(MAX_TOOL_RESULT_SCALE, toolBudgetScale(contextBudgetTokens));
}

/**
 * A limit sized for the core default window, scaled to the live prompt budget
 * (of the running tool call unless one is passed).
 */
export function scaleToolBudget(
  baseAtDefaultWindow: number,
  contextBudgetTokens: number | undefined = currentToolContextBudget()
): number {
  return Math.max(1, Math.round(baseAtDefaultWindow * toolBudgetScale(contextBudgetTokens)));
}

/**
 * How a running tool makes a call of its own (a script's MCP call): through
 * the chat's middleware chain, so permissions, hooks and plan mode judge it as
 * the native call it is, and its result is noted on the provenance ledger
 * like any tool result. `execute` is the inner tool; it runs only if admitted.
 */
export interface NestedToolCalls {
  run(call: ProviderToolCall, execute: (args: string) => Promise<string>): Promise<string>;
}

const nestedScope = new AsyncLocalStorage<NestedToolCalls>();

/** Run a tool batch whose calls may make nested calls through `nested`. */
export function runWithNestedToolCalls<T>(nested: NestedToolCalls, fn: () => T): T {
  return nestedScope.run(nested, fn);
}

/** The nested-call channel of the running batch; undefined outside a loop (no chain to judge a call). */
export function currentNestedToolCalls(): NestedToolCalls | undefined {
  return nestedScope.getStore();
}

/** Run one tool call with `signal` as its ambient cancellation. */
export function runWithToolCallSignal<T>(signal: AbortSignal | undefined, fn: () => T): T {
  return signalScope.run(signal, fn);
}

/** Abort signal of the tool call running in this async context, if any. */
export function currentToolCallSignal(): AbortSignal | undefined {
  return signalScope.getStore();
}

/** True once the running tool call was cancelled. */
export function toolCallAborted(): boolean {
  return signalScope.getStore()?.aborted === true;
}

/**
 * `timeoutMs` combined with the call's cancellation — for network requests
 * that already carry their own timeout.
 */
export function toolCallTimeoutSignal(timeoutMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs);
  const call = signalScope.getStore();
  return call ? AbortSignal.any([timeout, call]) : timeout;
}

/** Run a tool batch with the turn's live prompt budget (tokens) in scope. */
export function runWithToolContextBudget<T>(
  contextBudgetTokens: number | undefined,
  fn: () => T
): T {
  return budgetScope.run(contextBudgetTokens, fn);
}

/** The live prompt budget the running call's result is sized against, if known. */
export function currentToolContextBudget(): number | undefined {
  return budgetScope.getStore();
}

/** Run a tool batch with a reader of the conversation's earlier tool results in scope. */
export function runWithObservedToolResults<T>(
  read: (() => ObservedResults) | undefined,
  fn: () => T
): T {
  return observedScope.run(read, fn);
}

/** Earlier tool results of the conversation the running call belongs to (empty outside a run). */
export function currentObservedToolResults(): readonly ObservedToolResult[] {
  return observedScope.getStore()?.() ?? [];
}

/** What the user wrote in the conversation; `undefined` outside a run or when the reader does not carry it. */
export function currentObservedUserInput(): ObservedUserInput | undefined {
  return observedScope.getStore()?.().user;
}

interface HistoryLike {
  role: string;
  content?: unknown;
  tool_call_id?: string;
  tool_calls?: ReadonlyArray<{ id: string; function: { name: string; arguments: string } }>;
}

/** Pair each tool message of a provider history with the call that produced it. */
export function observedToolResultsFrom(messages: readonly HistoryLike[]): ObservedResults {
  const calls = new Map<string, { name: string; args: string }>();
  const out: ObservedToolResult[] = [];
  const texts: string[] = [];
  let nonText = false;
  for (const message of messages) {
    if (message.role === "user") {
      const parts = userMessageParts(message.content);
      texts.push(...parts.texts);
      nonText ||= parts.nonText;
    }
    for (const call of message.tool_calls ?? [])
      calls.set(call.id, { name: call.function.name, args: call.function.arguments });
    if (message.role !== "tool" || typeof message.content !== "string" || !message.tool_call_id)
      continue;
    const call = calls.get(message.tool_call_id);
    out.push({ toolName: call?.name ?? "", args: call?.args ?? "", content: message.content });
  }
  return Object.assign(out, { user: { texts, nonText } });
}

function userMessageParts(content: unknown): { texts: string[]; nonText: boolean } {
  if (typeof content === "string") return { texts: [content], nonText: false };
  const texts: string[] = [];
  let nonText = false;
  for (const part of Array.isArray(content) ? content : []) {
    const text = part && typeof part === "object" ? (part as { text?: unknown }).text : undefined;
    if (typeof text === "string") texts.push(text);
    else nonText = true;
  }
  return { texts, nonText };
}
