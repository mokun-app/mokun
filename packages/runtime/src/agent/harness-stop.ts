/**
 * Every text with which the harness ENDS a run, in one place. Producers import
 * the builders here and `decodeHarnessStop` reads a stored stop back to its
 * language-free code, so a stop text that is not in this file cannot reach the
 * client — there is nowhere else to spell it.
 */

/** Verification could not be made to pass — soft status, not a hard axe. */
export const HARNESS_STOP_QA_GATE = (attempts: number): string =>
  `Verification still failing after ${attempts} attempts — not claiming done. Continue on the next message if you want more fixes.`;

/** A deliverable stayed partial after its retries. */
export const HARNESS_STOP_DELIVERABLE_PARTIAL = (retries: number): string =>
  `Mokun stopped without claiming completion because a deliverable remained partial after ${retries} retries.`;

/** A project hook refused continuation. */
export const HARNESS_STOP_PROJECT_HOOK =
  "Mokun stopped because a project hook blocked continuation.";

/** The turn limit was reached — paused, explicitly not failed. */
export const HARNESS_STOP_MAX_TURNS = (maxTurns: number): string =>
  [
    `Maximum turn limit reached (${maxTurns}).`,
    "",
    "Work is paused, not failed. I stopped cleanly before making another model call.",
    "Ask me to continue and I will resume from the current workspace state, reread only the files needed for the next step, and keep going."
  ].join("\n");

/**
 * A harness-authored sentence inside a delivered answer that is not a stop:
 * the answer ended short of what the model meant to say, or the run was
 * cancelled with work still running. Carried as a `note` block so each client
 * reads it in its UI language.
 */
export type HarnessNote =
  | { code: "answer_cut_off" }
  | { code: "shell_tasks_cancelled"; count: number };

/** The base-language text of a note (the stored spelling the wire swaps). */
export function renderHarnessNote(note: HarnessNote): string {
  if (note.code === "answer_cut_off") {
    return "The answer was cut off at the output limit. Ask Mokun to continue if you need the rest.";
  }
  const noun = note.count === 1 ? "command" : "commands";
  return `Run cancelled with ${note.count} running shell ${noun} stopped.`;
}

/** What kept breaking the stream, for `stream_recovery_exhausted`. */
export type StreamStopCause =
  | {
      cause:
        | "tool_call_output"
        | "repetitive_output"
        | "forbidden_write_paths"
        | "fabricated_tool_results"
        | "tool_call_json"
        | "context_window_full"
        | "provider_transport"
        | "provider_rate_limit"
        | "provider_rejection";
    }
  | { cause: "cutoff_calls"; tool: string }
  | { cause: "truncated_writes"; path?: string };

const STREAM_CAUSE_TEXT = {
  tool_call_output: "tool-call output",
  repetitive_output: "repetitive output",
  forbidden_write_paths: "forbidden write paths mid-stream",
  fabricated_tool_results: "fabricated tool results",
  tool_call_json: "tool-call JSON",
  context_window_full: "context-window exhaustion",
  provider_transport: "provider connection failures",
  provider_rate_limit: "provider rate limits",
  provider_rejection: "provider request rejections"
} as const;

function streamStopCauseText(cause: StreamStopCause): string {
  if (cause.cause === "cutoff_calls") return `cut-off ${cause.tool} calls`;
  if (cause.cause === "truncated_writes") {
    return `truncated writes of ${cause.path ?? "the target file"}`;
  }
  return STREAM_CAUSE_TEXT[cause.cause];
}

/** The cause behind a rendered cause phrase (inverse of `streamStopCauseText`). */
function parseStreamStopCause(what: string): StreamStopCause | undefined {
  const fixed = (Object.keys(STREAM_CAUSE_TEXT) as (keyof typeof STREAM_CAUSE_TEXT)[]).find(
    (cause) => STREAM_CAUSE_TEXT[cause] === what
  );
  if (fixed) return { cause: fixed };
  const cutoff = /^cut-off (?<tool>.+) calls$/.exec(what)?.groups?.tool;
  if (cutoff) return { cause: "cutoff_calls", tool: cutoff };
  const path = /^truncated writes of (?<path>.+)$/.exec(what)?.groups?.path;
  if (path)
    return path === "the target file"
      ? { cause: "truncated_writes" }
      : { cause: "truncated_writes", path };
  return undefined;
}

/** A stream-integrity abort could not be recovered within its budget. */
export const HARNESS_STOP_STREAM_RECOVERY_EXHAUSTED = (cause: StreamStopCause): string =>
  `Mokun stopped after repeated ${streamStopCauseText(cause)} that recovery could not resolve.`;

/** Identical tool-call recovery exhausted; keep the last answer visible. */
export const HARNESS_STOP_LOOP_EXHAUSTED = (limit: number, stuckTool: string): string =>
  `Mokun paused after ${limit} repeated recovery attempts for ${stuckTool || "the same tool call"}. Continue if you want to try another approach.`;

/** Reasoning/tool cycle recovery exhausted; keep the last answer visible. */
export const HARNESS_STOP_REASONING_CYCLE_EXHAUSTED = (limit: number): string =>
  `Mokun paused after ${limit} repeated reasoning/tool cycles. Continue if you want to try another approach.`;

/** Empty-response recovery exhausted; keep the last answer visible. */
export const HARNESS_STOP_EMPTY_RESPONSES = (count: number): string =>
  `Mokun paused after ${count} empty responses. Continue if you want to try again.`;

/** Every call in a batch was rejected by the pre-guards too many times. */
export const HARNESS_STOP_GUARD_REJECTIONS = (limit: number): string =>
  `Mokun paused after ${limit} tool batches were rejected by safety or scope guards. Continue if you want to try another approach.`;

/** Consecutive failing tool batches outlived the shared loop-recovery budget. */
export const HARNESS_STOP_TOOL_FAILURES = (failures: number, attempts: number): string =>
  `Mokun paused after ${failures} consecutive failing tool batches and ${attempts} recovery attempts. Continue if you want to try another approach.`;

/** A tool the model called could not be restored onto the live surface. */
export const HARNESS_STOP_SURFACE_MISS = (tools: string): string =>
  `Mokun paused because tool(s) ${tools} could not be restored onto the live surface (refresh budget exhausted). Continue if you want to try again with one of the tools on the current request.`;

/**
 * Language-free code of a harness stop: carried on `turn_ended` and the stored
 * message (`StoreMessage.stopCode`) so the store and clients decide on the
 * code, never on the English stop line.
 */
export type HarnessStopCode =
  | "verification_failing"
  | "deliverable_partial"
  | "project_hook"
  | "max_turns"
  | "stream_recovery_exhausted"
  | "repeated_tool_call"
  | "reasoning_cycle"
  | "empty_responses"
  | "guard_rejections"
  | "tool_failures"
  | "tool_surface_miss"
  // Retired stops — decoded from old transcripts only.
  | "residual_open_work"
  | "unknown_tool"
  | "task_budget";

/**
 * One matcher per stop above, keyed by its code. Written as prefixes/patterns
 * rather than equality because blocked delivery may preserve the model draft
 * after the authoritative stop under an explicit unverified-progress label.
 * It reads the harness's own canonical lines: `completeTurn` decodes the code
 * once where the stop is produced, and old transcripts without a code decode
 * here too.
 */
const HARNESS_STOP_PATTERNS: ReadonlyArray<readonly [HarnessStopCode, RegExp]> = [
  [
    "verification_failing",
    /(?:^|\n)\s*Verification still failing after \d+ attempts — not claiming done\./
  ],
  ["verification_failing", /(?:^|\n)\s*Mokun stopped after \d+ failed verification attempts\./],
  [
    "residual_open_work",
    /(?:^|\n)\s*Mokun stopped with residual open work after \d+ completion redirects\./
  ],
  [
    "deliverable_partial",
    /(?:^|\n)\s*Mokun stopped without claiming completion because a deliverable remained partial/
  ],
  ["project_hook", /(?:^|\n)\s*Mokun stopped because a project hook blocked continuation\./],
  [
    "repeated_tool_call",
    /(?:^|\n)\s*Mokun paused after \d+ repeated recovery attempts for .+\. Continue if you want to try another approach\./
  ],
  [
    "reasoning_cycle",
    /(?:^|\n)\s*Mokun paused after \d+ repeated reasoning\/tool cycles\. Continue if you want to try another approach\./
  ],
  [
    "empty_responses",
    /(?:^|\n)\s*Mokun paused after \d+ empty responses\. Continue if you want to try again\./
  ],
  [
    "guard_rejections",
    /(?:^|\n)\s*Mokun paused after \d+ tool batches were rejected by safety or scope guards\./
  ],
  [
    "tool_failures",
    /(?:^|\n)\s*Mokun paused after \d+ consecutive failing tool batches and \d+ recovery attempts\./
  ],
  [
    "tool_surface_miss",
    /(?:^|\n)\s*Mokun paused because tool\(s\) .+ could not be restored onto the live surface/
  ],
  [
    "unknown_tool",
    /(?:^|\n)\s*Mokun paused after repeated calls to unknown tool\(s\) .+\. Continue if you want to try again\./
  ],
  ["task_budget", /(?:^|\n)\s*Task token budget reached — pausing with a status report\./],
  ["max_turns", /(?:^|\n)\s*Maximum turn limit reached \(\d+\)\./],
  [
    "stream_recovery_exhausted",
    /(?:^|\n)\s*Mokun stopped after repeated .+ that recovery could not resolve\./
  ]
];

/** The stop code of a harness stop line, or undefined for any other text. */
export function harnessStopCodeOf(text: string): HarnessStopCode | undefined {
  return HARNESS_STOP_PATTERNS.find(([, pattern]) => pattern.test(text))?.[0];
}

/** Stops a live producer still writes — every catalog language renders each of them. */
export type LiveHarnessStopCode = Exclude<
  HarnessStopCode,
  "residual_open_work" | "unknown_tool" | "task_budget"
>;

/** The values a live stop line was rendered from (numbers, tool names, a stream cause). */
export type HarnessStopArgs = Record<string, string | number>;

export interface HarnessStop {
  code: HarnessStopCode;
  /** Absent for retired stops and lines older than their args. */
  args?: HarnessStopArgs;
}

type Groups = Record<string, string>;
const count = (value: string | undefined): number => Number(value);

/**
 * The args of each live stop, read back from its canonical line — the exact
 * inverse of the `HARNESS_STOP_*` renderers above (pinned by a round trip in
 * `harness-stop.test.ts`), so a stop line can be shown in another UI language.
 */
const HARNESS_STOP_ARG_PATTERNS: {
  readonly [C in HarnessStopCode]?: readonly [
    RegExp,
    (groups: Groups) => HarnessStopArgs | undefined
  ];
} = {
  verification_failing: [
    /Verification still failing after (?<attempts>\d+) attempts — not claiming done\./,
    (g) => ({ attempts: count(g.attempts) })
  ],
  deliverable_partial: [
    /a deliverable remained partial after (?<retries>\d+) retries\./,
    (g) => ({ retries: count(g.retries) })
  ],
  project_hook: [/Mokun stopped because a project hook blocked continuation\./, () => ({})],
  max_turns: [
    /Maximum turn limit reached \((?<maxTurns>\d+)\)\./,
    (g) => ({ maxTurns: count(g.maxTurns) })
  ],
  stream_recovery_exhausted: [
    /Mokun stopped after repeated (?<what>.+?) that recovery could not resolve\./,
    (g) => {
      const cause = parseStreamStopCause(g.what ?? "");
      return cause && { ...cause };
    }
  ],
  repeated_tool_call: [
    /Mokun paused after (?<limit>\d+) repeated recovery attempts for (?<tool>.+?)\. Continue if you want to try another approach\./,
    (g) =>
      g.tool === "the same tool call"
        ? { limit: count(g.limit) }
        : { limit: count(g.limit), tool: g.tool ?? "" }
  ],
  reasoning_cycle: [
    /Mokun paused after (?<limit>\d+) repeated reasoning\/tool cycles\./,
    (g) => ({ limit: count(g.limit) })
  ],
  empty_responses: [
    /Mokun paused after (?<count>\d+) empty responses\./,
    (g) => ({ count: count(g.count) })
  ],
  guard_rejections: [
    /Mokun paused after (?<limit>\d+) tool batches were rejected by safety or scope guards\./,
    (g) => ({ limit: count(g.limit) })
  ],
  tool_failures: [
    /Mokun paused after (?<failures>\d+) consecutive failing tool batches and (?<attempts>\d+) recovery attempts\./,
    (g) => ({ failures: count(g.failures), attempts: count(g.attempts) })
  ],
  tool_surface_miss: [
    /Mokun paused because tool\(s\) (?<tools>.+?) could not be restored onto the live surface/,
    (g) => ({ tools: g.tools ?? "" })
  ]
};

/** The stop a harness stop line encodes — its code and, for live stops, its args. */
export function decodeHarnessStop(text: string): HarnessStop | undefined {
  const code = harnessStopCodeOf(text);
  if (!code) return undefined;
  const decoder = HARNESS_STOP_ARG_PATTERNS[code];
  const match = decoder?.[0].exec(text);
  const args = decoder && match ? decoder[1](match.groups ?? {}) : undefined;
  return args ? { code, args } : { code };
}

/** Typed reader for a stop's stream cause. */
export function streamStopCauseOf(args: HarnessStopArgs): StreamStopCause | undefined {
  const cause = args.cause;
  if (cause === "cutoff_calls") {
    return typeof args.tool === "string" ? { cause, tool: args.tool } : undefined;
  }
  if (cause === "truncated_writes") {
    return typeof args.path === "string" ? { cause, path: args.path } : { cause };
  }
  return typeof cause === "string" && Object.hasOwn(STREAM_CAUSE_TEXT, cause)
    ? { cause: cause as keyof typeof STREAM_CAUSE_TEXT }
    : undefined;
}

/** The base-language stop line of a decoded stop, or undefined without (valid) args. */
export function renderHarnessStopLine(stop: HarnessStop): string | undefined {
  const a = stop.args;
  if (!a) return undefined;
  const n = (key: string): number | undefined => (typeof a[key] === "number" ? a[key] : undefined);
  const t = (key: string): string | undefined => (typeof a[key] === "string" ? a[key] : undefined);
  const need = <T>(value: T | undefined, render: (value: T) => string): string | undefined =>
    value === undefined ? undefined : render(value);
  switch (stop.code) {
    case "verification_failing":
      return need(n("attempts"), HARNESS_STOP_QA_GATE);
    case "deliverable_partial":
      return need(n("retries"), HARNESS_STOP_DELIVERABLE_PARTIAL);
    case "project_hook":
      return HARNESS_STOP_PROJECT_HOOK;
    case "max_turns":
      return need(n("maxTurns"), HARNESS_STOP_MAX_TURNS);
    case "stream_recovery_exhausted":
      return need(streamStopCauseOf(a), HARNESS_STOP_STREAM_RECOVERY_EXHAUSTED);
    case "repeated_tool_call":
      return need(n("limit"), (limit) => HARNESS_STOP_LOOP_EXHAUSTED(limit, t("tool") ?? ""));
    case "reasoning_cycle":
      return need(n("limit"), HARNESS_STOP_REASONING_CYCLE_EXHAUSTED);
    case "empty_responses":
      return need(n("count"), HARNESS_STOP_EMPTY_RESPONSES);
    case "guard_rejections":
      return need(n("limit"), HARNESS_STOP_GUARD_REJECTIONS);
    case "tool_failures": {
      const attempts = n("attempts");
      return (
        need(n("failures"), (failures) =>
          attempts === undefined ? "" : HARNESS_STOP_TOOL_FAILURES(failures, attempts)
        ) || undefined
      );
    }
    case "tool_surface_miss":
      return need(t("tools"), HARNESS_STOP_SURFACE_MISS);
    default:
      return undefined;
  }
}

/** True when this assistant text ends the run by harness decision. */
export function isHarnessStopText(text: string): boolean {
  return harnessStopCodeOf(text) !== undefined;
}
