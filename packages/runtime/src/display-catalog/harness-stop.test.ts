/**
 * Every stop text a producer writes decodes back to its language-free code, so
 * a stored stop is recognised and re-rendered in each client's UI language.
 */
import { describe, expect, it } from "vitest";

import {
  HARNESS_STOP_DELIVERABLE_PARTIAL,
  HARNESS_STOP_EMPTY_RESPONSES,
  HARNESS_STOP_GUARD_REJECTIONS,
  HARNESS_STOP_LOOP_EXHAUSTED,
  HARNESS_STOP_MAX_TURNS,
  HARNESS_STOP_PROJECT_HOOK,
  HARNESS_STOP_QA_GATE,
  HARNESS_STOP_REASONING_CYCLE_EXHAUSTED,
  HARNESS_STOP_STREAM_RECOVERY_EXHAUSTED,
  HARNESS_STOP_SURFACE_MISS,
  HARNESS_STOP_TOOL_FAILURES,
  decodeHarnessStop,
  harnessStopCodeOf,
  isHarnessStopText,
  renderHarnessStopLine,
  type HarnessStop,
  type HarnessStopCode
} from "./harness-stop.js";
import { formatOpenWorkAcceptedNote } from "../agent/done-arbitration.js";

/** Every stop builder's output must be recognised by the matcher. */
const ALL_HARNESS_STOP_SAMPLES: readonly string[] = [
  HARNESS_STOP_QA_GATE(2),
  // Retired open-work stop: no producer, still decoded from old transcripts.
  "Mokun stopped with residual open work after 2 completion redirects.",
  HARNESS_STOP_DELIVERABLE_PARTIAL(2),
  HARNESS_STOP_PROJECT_HOOK,
  // Retired task-budget stop: no producer, still decoded from old transcripts.
  "Task token budget reached — pausing with a status report.",
  HARNESS_STOP_MAX_TURNS(40),
  HARNESS_STOP_LOOP_EXHAUSTED(3, "workspace_read"),
  HARNESS_STOP_REASONING_CYCLE_EXHAUSTED(3),
  HARNESS_STOP_EMPTY_RESPONSES(3),
  HARNESS_STOP_GUARD_REJECTIONS(16),
  HARNESS_STOP_TOOL_FAILURES(5, 3),
  HARNESS_STOP_SURFACE_MISS("workspace_read"),
  // Retired unknown-tool stop: no producer, still decoded from old transcripts.
  "Mokun paused after repeated calls to unknown tool(s) read_file. Continue if you want to try again.",
  HARNESS_STOP_STREAM_RECOVERY_EXHAUSTED({ cause: "forbidden_write_paths" })
];

describe("every harness stop is recognised as one", () => {
  it.each(ALL_HARNESS_STOP_SAMPLES)("recognises %s", (sample) => {
    expect(isHarnessStopText(sample)).toBe(true);
  });

  it("still recognises the stop when it is appended after the answer (D5)", () => {
    for (const sample of ALL_HARNESS_STOP_SAMPLES) {
      expect(isHarnessStopText(`Here is what I built.\n\n---\n\n${sample}`)).toBe(true);
    }
  });

  it("does not fire on an ordinary answer or on the accepted-work note (D1)", () => {
    expect(isHarnessStopText("Done — the parser now handles the empty case.")).toBe(false);
    // The acceptance note lists open todos on a DELIVERED answer; it is not a stop.
    expect(
      isHarnessStopText(
        formatOpenWorkAcceptedNote([{ status: "pending", content: "wire the HUD" }])
      )
    ).toBe(false);
  });
});

describe("every stop has its language-free code", () => {
  it("decodes each producer's line to its own code", () => {
    const expected: Array<[string, HarnessStopCode]> = [
      [HARNESS_STOP_QA_GATE(2), "verification_failing"],
      [HARNESS_STOP_DELIVERABLE_PARTIAL(2), "deliverable_partial"],
      [HARNESS_STOP_PROJECT_HOOK, "project_hook"],
      [HARNESS_STOP_MAX_TURNS(40), "max_turns"],
      [HARNESS_STOP_LOOP_EXHAUSTED(3, "workspace_read"), "repeated_tool_call"],
      [HARNESS_STOP_REASONING_CYCLE_EXHAUSTED(3), "reasoning_cycle"],
      [HARNESS_STOP_EMPTY_RESPONSES(3), "empty_responses"],
      [HARNESS_STOP_GUARD_REJECTIONS(16), "guard_rejections"],
      [HARNESS_STOP_TOOL_FAILURES(5, 3), "tool_failures"],
      [HARNESS_STOP_SURFACE_MISS("workspace_read"), "tool_surface_miss"],
      [
        HARNESS_STOP_STREAM_RECOVERY_EXHAUSTED({ cause: "cutoff_calls", tool: "workspace_write" }),
        "stream_recovery_exhausted"
      ]
    ];
    for (const [text, code] of expected) expect(harnessStopCodeOf(text), text).toBe(code);
    expect(harnessStopCodeOf("Done — the parser now handles the empty case.")).toBeUndefined();
  });
});

/** Every live stop with its args — what a stop line is shown in another UI language from. */
const LIVE_STOPS: readonly HarnessStop[] = [
  { code: "verification_failing", args: { attempts: 1 } },
  { code: "deliverable_partial", args: { retries: 0 } },
  { code: "project_hook", args: {} },
  { code: "max_turns", args: { maxTurns: 2000 } },
  { code: "stream_recovery_exhausted", args: { cause: "repetitive_output" } },
  { code: "stream_recovery_exhausted", args: { cause: "cutoff_calls", tool: "workspace_write" } },
  { code: "stream_recovery_exhausted", args: { cause: "truncated_writes", path: "src/a b.ts" } },
  { code: "stream_recovery_exhausted", args: { cause: "truncated_writes" } },
  { code: "repeated_tool_call", args: { limit: 3, tool: "workspace_read" } },
  { code: "repeated_tool_call", args: { limit: 3 } },
  { code: "reasoning_cycle", args: { limit: 4 } },
  { code: "empty_responses", args: { count: 3 } },
  { code: "guard_rejections", args: { limit: 16 } },
  { code: "tool_failures", args: { failures: 5, attempts: 3 } },
  { code: "tool_surface_miss", args: { tools: "web_fetch, git" } }
];

describe("a stop line decodes back to the stop it was rendered from", () => {
  it.each(LIVE_STOPS)("round-trips $code $args", (stop) => {
    const line = renderHarnessStopLine(stop);
    expect(line).toBeTruthy();
    expect(decodeHarnessStop(`Partial answer.\n\n${line}\n\nDetails follow.`)).toEqual(stop);
  });

  it("covers every live stop code", () => {
    const retired = new Set<HarnessStopCode>(["residual_open_work", "unknown_tool", "task_budget"]);
    const live = new Set(LIVE_STOPS.map((stop) => stop.code));
    for (const sample of ALL_HARNESS_STOP_SAMPLES) {
      const code = harnessStopCodeOf(sample)!;
      if (!retired.has(code)) expect(live.has(code), code).toBe(true);
    }
  });

  it("keeps retired stops decodable without args", () => {
    expect(decodeHarnessStop("Task token budget reached — pausing with a status report.")).toEqual({
      code: "task_budget"
    });
  });
});
