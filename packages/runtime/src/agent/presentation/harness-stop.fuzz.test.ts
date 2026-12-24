import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";

import {
  decodeHarnessStop,
  harnessStopCodeOf,
  isHarnessStopText,
  renderHarnessStopLine,
  type HarnessStop,
  type LiveHarnessStopCode
} from "./harness-stop.js";

const count = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER });
const toolName = fc.stringMatching(/^[a-z][a-z0-9_]{0,24}$/);
const pathText = fc.stringMatching(/^[A-Za-z0-9_][A-Za-z0-9_./ -]{0,30}$/);

const SIMPLE_CAUSES = [
  "tool_call_output",
  "repetitive_output",
  "forbidden_write_paths",
  "fabricated_tool_results",
  "tool_call_json",
  "context_window_full",
  "provider_transport",
  "provider_rate_limit",
  "provider_rejection"
] as const;

/** Every live stop with arguments drawn across their whole range. */
const liveStop: fc.Arbitrary<HarnessStop & { code: LiveHarnessStopCode }> = fc.oneof(
  count.map((attempts) => ({ code: "verification_failing" as const, args: { attempts } })),
  count.map((retries) => ({ code: "deliverable_partial" as const, args: { retries } })),
  fc.constant({ code: "project_hook" as const, args: {} }),
  count.map((maxTurns) => ({ code: "max_turns" as const, args: { maxTurns } })),
  fc
    .constantFrom(...SIMPLE_CAUSES)
    .map((cause) => ({ code: "stream_recovery_exhausted" as const, args: { cause } })),
  toolName.map((tool) => ({
    code: "stream_recovery_exhausted" as const,
    args: { cause: "cutoff_calls", tool }
  })),
  pathText.map((path) => ({
    code: "stream_recovery_exhausted" as const,
    args: { cause: "truncated_writes", path }
  })),
  fc.constant({ code: "stream_recovery_exhausted" as const, args: { cause: "truncated_writes" } }),
  fc
    .tuple(count, toolName)
    .map(([limit, tool]) => ({ code: "repeated_tool_call" as const, args: { limit, tool } })),
  count.map((limit) => ({ code: "repeated_tool_call" as const, args: { limit } })),
  count.map((limit) => ({ code: "reasoning_cycle" as const, args: { limit } })),
  count.map((n) => ({ code: "empty_responses" as const, args: { count: n } })),
  count.map((limit) => ({ code: "guard_rejections" as const, args: { limit } })),
  fc.tuple(count, count).map(([failures, attempts]) => ({
    code: "tool_failures" as const,
    args: { failures, attempts }
  })),
  fc.array(toolName, { minLength: 1, maxLength: 4 }).map((names) => ({
    code: "tool_surface_miss" as const,
    args: { tools: names.join(", ") }
  }))
);

const answerText = fc.string({ maxLength: 80 }).map((s) => s.replace(/\r/g, ""));

describe("harness stop line properties", () => {
  it("a rendered stop line decodes back to the stop it came from, inside any answer", () => {
    fc.assert(
      fc.property(liveStop, answerText, answerText, (stop, before, after) => {
        const line = renderHarnessStopLine(stop);
        expect(line).toBeTruthy();
        const text = `${before}\n\n${line}\n\n${after}`;
        expect(isHarnessStopText(text)).toBe(true);
        expect(harnessStopCodeOf(text)).toBe(stop.code);
        expect(decodeHarnessStop(text)).toEqual(stop);
        expect(decodeHarnessStop(line!)).toEqual(stop);
      }),
      fuzzParams(500)
    );
  });

  it("a stop that lost its arguments renders nothing rather than a broken line", () => {
    fc.assert(
      fc.property(liveStop, (stop) => {
        expect(renderHarnessStopLine({ code: stop.code })).toBeUndefined();
        const unrelated = renderHarnessStopLine({ code: stop.code, args: { unrelated: "x" } });
        expect(typeof unrelated).toBe(stop.code === "project_hook" ? "string" : "undefined");
      }),
      fuzzParams(100)
    );
  });

  it("decoding arbitrary text never throws and only ever names a stop whose line is in it", () => {
    fc.assert(
      fc.property(fc.oneof(answerText, fc.string({ unit: "binary", maxLength: 200 })), (text) => {
        const stop = decodeHarnessStop(text);
        expect(isHarnessStopText(text)).toBe(stop !== undefined);
        if (stop?.args) expect(renderHarnessStopLine(stop)).toBeTypeOf("string");
      }),
      fuzzParams(400)
    );
  });
});
