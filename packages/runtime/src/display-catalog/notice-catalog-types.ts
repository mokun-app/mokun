/**
 * Shape of one language's notice table in the display catalog.
 *
 * A renderer reads the notice's stored args and returns its text, or undefined
 * when the args lack what the text needs — a notice stored before its args
 * carried everything then keeps its stored text. Live producers are typed by
 * `NoticeArgsByKind`, so the base renderer always returns text for them.
 *
 * Failure notices (`run_failed`, `start_failed`, `mcp_prompt_failed`,
 * `compaction_failed`) read "title, colon, detail" in every language except
 * the base, whose legacy dressings stay byte-identical: the kind already says
 * it is a failure, so no "Error" prefix and no brackets. The colon is the
 * language's own (`: `, French ` : ` with U+202F, CJK `：`).
 */

import {
  START_FAILED_SOURCES,
  type NoticeArgsByKind,
  type NoticeKind,
  type ProviderRetryFailure,
  type StartFailedSource
} from "../contracts/notice-types.js";
import type { DisplayPhrase } from "../contracts/presentation-types.js";
import { displayInline } from "../utils/skill-hook-display.js";

/** What a notice renders from: its scalar args and its phrase args. */
export type NoticeRenderArgs = Readonly<Record<string, string | number | boolean | DisplayPhrase>>;

export type NoticeRenderer = (args: NoticeRenderArgs) => string | undefined;

export type NoticeCatalog = { readonly [K in NoticeKind]: NoticeRenderer };

/** The chat and reason of a `session_request_*` notice, or undefined. */
export function sessionRequestParts(
  args: NoticeRenderArgs
): { chat: string; reason: string } | undefined {
  const chat = textArg(args, "chat");
  const reason = textArg(args, "reason");
  return chat === undefined || reason === undefined ? undefined : { chat, reason };
}

type PullRequestNews = NoticeArgsByKind["pull_request_care"]["news"];

/** The text of a `pull_request_care` notice, from the language's sentence per kind of news. */
export function pullRequestCareText(
  args: NoticeRenderArgs,
  texts: Record<Exclude<PullRequestNews, "stuck">, (number: number) => string> & {
    stuck: (number: number, checks: string) => string;
  }
): string | undefined {
  const number = countArg(args, "number");
  const news = textArg(args, "news");
  if (number === undefined) return undefined;
  if (
    news === "ready" ||
    news === "conflict" ||
    news === "merged" ||
    news === "closed" ||
    news === "stopped"
  ) {
    return texts[news](number);
  }
  const checks = textArg(args, "checks");
  return news === "stuck" && checks ? texts.stuck(number, displayInline(checks, 200)) : undefined;
}

/** The parts of an `agent_script_result` notice, or undefined. */
export function scriptResultParts(
  args: NoticeRenderArgs
): { command: string; exitCode: number; output: string } | undefined {
  const command = textArg(args, "command");
  const exitCode = countArg(args, "exitCode");
  const output = textArg(args, "output");
  return command === undefined || exitCode === undefined || output === undefined
    ? undefined
    : { command, exitCode, output };
}

/** The command and its output as one fenced block; the fence outgrows any fence inside the output. */
export function scriptBlock(command: string, output: string): string {
  const longest = Math.max(0, ...(output.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}\n$ ${command}\n${output}\n${fence}`;
}

/** A string arg, or undefined. */
export function textArg(args: NoticeRenderArgs, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
}

/** A numeric arg, or undefined. */
export function countArg(args: NoticeRenderArgs, key: string): number | undefined {
  const value = args[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/** The message count a completed `context_compacted` row names, or undefined (no count, or nothing replaced). */
export function compactedCount(args: NoticeRenderArgs): number | undefined {
  const count = countArg(args, "replacedMessages");
  return count !== undefined && count > 0 ? count : undefined;
}

/** `verification_incomplete` → `verification incomplete` (an audit code, shown as is in every language). */
export function humanizeCode(code: string): string {
  return code.trim().replace(/[_-]+/g, " ").toLowerCase();
}

/**
 * The parts of a `checkpoint_restored` notice, or undefined when its counts are
 * missing; `files` is undefined when nothing failed to restore.
 */
export function checkpointParts(args: NoticeRenderArgs):
  | {
      filesChanged: number;
      runs: number;
      rewound: boolean;
      files: string | undefined;
      shellRan: boolean;
    }
  | undefined {
  const filesChanged = countArg(args, "filesChanged");
  const runs = countArg(args, "runs");
  if (filesChanged === undefined || runs === undefined) return undefined;
  const notRestored = countArg(args, "notRestored") ?? 0;
  const files = textArg(args, "notRestoredFiles");
  if (notRestored > 0 && files === undefined) return undefined;
  return {
    filesChanged,
    runs,
    rewound: args.conversationRewound === true,
    files: notRestored > 0 ? files : undefined,
    shellRan: args.shellRan === true
  };
}

/** The variant of a `turn_discarded` notice with its one text arg, or undefined. */
export function discardParts(args: NoticeRenderArgs):
  | { variant: "reason"; reason: string; copy: unknown }
  | { variant: "retrying"; code: string }
  | { variant: "withdrew"; code: string | undefined }
  | {
      variant: "provider_retry";
      failure: ProviderRetryFailure;
      seconds: number;
      attempt: number;
      limit: number;
    }
  | { variant: "provider_wait_too_long"; seconds: number; maxSeconds: number }
  | undefined {
  const variant = textArg(args, "variant");
  if (variant === "reason") {
    const reason = textArg(args, "reason");
    return reason === undefined ? undefined : { variant, reason, copy: args.copy };
  }
  if (variant === "retrying") {
    const code = textArg(args, "code");
    return code === undefined ? undefined : { variant, code: humanizeCode(code) };
  }
  if (variant === "withdrew") {
    const code = textArg(args, "code");
    return { variant, code: code === undefined ? undefined : humanizeCode(code) };
  }
  const seconds = countArg(args, "seconds");
  if (variant === "provider_retry") {
    const failure = PROVIDER_RETRY_FAILURES.find((value) => value === textArg(args, "failure"));
    const attempt = countArg(args, "attempt");
    const limit = countArg(args, "limit");
    return failure === undefined ||
      seconds === undefined ||
      attempt === undefined ||
      limit === undefined
      ? undefined
      : { variant, failure, seconds, attempt, limit };
  }
  if (variant === "provider_wait_too_long") {
    const maxSeconds = countArg(args, "maxSeconds");
    return seconds === undefined || maxSeconds === undefined
      ? undefined
      : { variant, seconds, maxSeconds };
  }
  return undefined;
}

const PROVIDER_RETRY_FAILURES = ["stream_dropped", "rate_limited", "not_serving"] as const;

const CONSENT_REASONS = ["changed", "unpinnable", "failed"] as const;

/** The parts of a `skill_hook_consent` notice, or undefined. */
export function consentParts(
  args: NoticeRenderArgs
): { skill: string; reason: (typeof CONSENT_REASONS)[number]; detail: string } | undefined {
  const skill = textArg(args, "skill");
  const reason = CONSENT_REASONS.find((candidate) => candidate === textArg(args, "reason"));
  if (skill === undefined || reason === undefined) return undefined;
  return { skill, reason, detail: textArg(args, "detail") ?? "" };
}

/** The parts of a `start_failed` notice, or undefined. */
export function startFailedParts(
  args: NoticeRenderArgs
): { source: StartFailedSource; detail: string } | undefined {
  const source = START_FAILED_SOURCES.find((candidate) => candidate === textArg(args, "source"));
  const detail = textArg(args, "detail");
  return source === undefined || detail === undefined ? undefined : { source, detail };
}

/** One language's failure title per `start_failed` source. */
export type StartFailedTitles = { readonly [S in StartFailedSource]: string };

/** The parts of a `session_restored` notice, or undefined. */
export function sessionParts(
  args: NoticeRenderArgs
): { session: string; messages: number } | undefined {
  const session = textArg(args, "session");
  const messages = countArg(args, "messages");
  return session === undefined || messages === undefined ? undefined : { session, messages };
}

/** The server and port of an `mcp_callback_port_busy` notice, or undefined when either is missing. */
export function portBusyParts(
  args: NoticeRenderArgs
): { server: string; port: number } | undefined {
  const server = textArg(args, "server");
  const port = countArg(args, "port");
  return server === undefined || port === undefined ? undefined : { server, port };
}

/** The server and reason of an `mcp_sign_in_required` notice, or undefined when either is missing. */
export function signInParts(
  args: NoticeRenderArgs
): { server: string; reason: string } | undefined {
  const server = textArg(args, "server");
  const reason = textArg(args, "reason");
  return server === undefined || reason === undefined ? undefined : { server, reason };
}

/** Renders `template` with the string args `keys`, or undefined when one is missing. */
export function withTexts<K extends string>(
  args: NoticeRenderArgs,
  keys: readonly K[],
  template: (values: Record<K, string>) => string
): string | undefined {
  const values = {} as Record<K, string>;
  for (const key of keys) {
    const value = textArg(args, key);
    if (value === undefined) return undefined;
    values[key] = value;
  }
  return template(values);
}

/** The parts of a `database_set_aside` notice, or undefined when one is missing. */
export function setAsideParts(
  args: NoticeRenderArgs
): { database: string; movedTo: string; recovered: boolean } | undefined {
  const database = textArg(args, "database");
  const movedTo = textArg(args, "movedTo");
  return database === undefined || movedTo === undefined
    ? undefined
    : { database, movedTo, recovered: args.recovered === true };
}

/** The parts of a `database_newer` notice, or undefined when one is missing. */
export function newerDatabaseParts(
  args: NoticeRenderArgs
): { database: string; found: number; supported: number } | undefined {
  const database = textArg(args, "database");
  const found = countArg(args, "found");
  const supported = countArg(args, "supported");
  return database === undefined || found === undefined || supported === undefined
    ? undefined
    : { database, found, supported };
}

/** The parts of a `database_migration_failed` notice, or undefined when one is missing. */
export function migrationFailedParts(
  args: NoticeRenderArgs
): { database: string; error: string; backup: string | undefined } | undefined {
  const database = textArg(args, "database");
  const error = textArg(args, "error");
  return database === undefined || error === undefined
    ? undefined
    : { database, error, backup: textArg(args, "backup") };
}
