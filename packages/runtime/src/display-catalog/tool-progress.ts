/**
 * Live progress of a running tool call — the one channel through which a
 * long-running tool says what it is doing right now (deep research rounds,
 * pages of a multi-URL fetch, …).
 *
 * The scope is ambient (AsyncLocalStorage) for the same reason as the shell
 * task owner: handlers are reached through shared executor closures, and a
 * tool that delegates to another handler (deep_research → web_fetch) keeps
 * reporting into the step of the call the model made. The tool executor opens
 * one scope per call; without a scope (tests, sub-agent runs, headless
 * helpers) reporting is a no-op, so a tool never depends on being observed.
 *
 * Progress is presentation only: it lands on the live rail step
 * (`TurnStepSnapshot.activity` / `detail.list` / `liveOutput`) and never in model history.
 */

import { AsyncLocalStorage } from "node:async_hooks";

import { renderBasePhrase } from "./render-phrase.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface ToolProgressPage {
  url: string;
  title?: string;
}

export interface ToolProgressUpdate {
  /** What the tool does right now — replaces the previous line. */
  activity?: string;
  /** Display-catalog phrase behind `activity`, shown in each client's UI language. */
  activityPhrase?: DisplayPhrase;
  /** Pages the tool has read since its last report; the running row lists them. */
  pages?: ToolProgressPage[];
  /** The newest part of what the tool printed so far — replaces the previous text. */
  output?: string;
  /** The shell task the call waits on, once the user may want to stop just it. */
  shellTaskId?: string;
}

export type ToolProgressSink = (update: ToolProgressUpdate) => void;

const progressScope = new AsyncLocalStorage<ToolProgressSink | null>();

/** Run one tool call with `sink` receiving every progress report made inside it. */
export function runWithToolProgress<T>(sink: ToolProgressSink | null, fn: () => T): T {
  return progressScope.run(sink, fn);
}

function deliver(sink: ToolProgressSink, update: ToolProgressUpdate): void {
  try {
    sink(update);
  } catch (error) {
    // Observation must never fail the tool it observes.
    console.warn(`[tool-progress] sink failed: ${unknownErrorMessage(error)}`);
  }
}

/** A progress report: the activity as a catalog phrase (preferred) or as data text. */
export interface ToolProgressReport {
  activity?: string | DisplayPhrase;
  pages?: ToolProgressPage[];
  output?: string;
  shellTaskId?: string;
}

/** Report progress for the tool call running in this async context (no-op outside one). */
export function reportToolProgress(report: ToolProgressReport): void {
  const sink = progressScope.getStore();
  if (!sink) return;
  const { activity, pages, output, shellTaskId } = report;
  deliver(sink, {
    ...(typeof activity === "string" ? { activity } : {}),
    ...(activity && typeof activity !== "string"
      ? { activity: renderBasePhrase(activity), activityPhrase: activity }
      : {}),
    ...(pages ? { pages } : {}),
    ...(output !== undefined ? { output } : {}),
    ...(shellTaskId ? { shellTaskId } : {})
  });
}

/**
 * The running call's reporter, bound now. For callbacks that fire outside the
 * call's async context — protocol notifications on a shared connection (MCP
 * `notifications/progress`), events of a long-lived worker. Null outside a call.
 */
export function captureToolProgress(): ToolProgressSink | null {
  const sink = progressScope.getStore();
  return sink ? (update) => deliver(sink, update) : null;
}

/** Host of a URL without `www.` — the short page label progress lines use. */
export function progressHostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
