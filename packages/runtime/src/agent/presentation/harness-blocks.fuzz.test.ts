import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";
import type { HarnessTextBlock } from "../../contracts/agent-state.js";
import {
  renderHarnessStopLine,
  type HarnessStopArgs,
  type HarnessStopCode
} from "../../display-catalog/harness-stop.js";
import { BASE_DISPLAY_LOCALE, DISPLAY_LOCALES } from "../../utils/display-locale.js";
import { localizeHarnessBlocksMessage, renderHarnessBlock } from "./harness-blocks.js";

const count = fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER });
const toolName = fc.stringMatching(/^[a-z][a-z0-9_]{0,24}$/);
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

const stop = (code: HarnessStopCode, args: HarnessStopArgs): HarnessTextBlock => ({
  kind: "stop",
  code,
  args
});

/** Every live stop with arguments drawn across their whole range. */
const stopBlock: fc.Arbitrary<HarnessTextBlock> = fc.oneof(
  count.map((attempts) => stop("verification_failing", { attempts })),
  count.map((retries) => stop("deliverable_partial", { retries })),
  fc.constant(stop("project_hook", {})),
  count.map((maxTurns) => stop("max_turns", { maxTurns })),
  fc.constantFrom(...SIMPLE_CAUSES).map((cause) => stop("stream_recovery_exhausted", { cause })),
  toolName.map((tool) => stop("stream_recovery_exhausted", { cause: "cutoff_calls", tool })),
  toolName.map((path) => stop("stream_recovery_exhausted", { cause: "truncated_writes", path })),
  fc.tuple(count, toolName).map(([limit, tool]) => stop("repeated_tool_call", { limit, tool })),
  count.map((limit) => stop("reasoning_cycle", { limit })),
  count.map((n) => stop("empty_responses", { count: n })),
  count.map((limit) => stop("guard_rejections", { limit })),
  fc
    .tuple(count, count)
    .map(([failures, attempts]) => stop("tool_failures", { failures, attempts })),
  toolName.map((tools) => stop("tool_surface_miss", { tools }))
);

const prose = fc.string({ maxLength: 60 }).filter((text) => !text.includes("Mokun"));

describe("harness stop block properties", () => {
  it("every live stop renders in every language, the base one as the stored line", () => {
    fc.assert(
      fc.property(stopBlock, (block) => {
        if (block.kind !== "stop") return;
        for (const locale of DISPLAY_LOCALES) {
          const text = renderHarnessBlock(locale, block);
          expect(text, `${locale} ${block.code}`).toBeTypeOf("string");
          expect(text!.length).toBeGreaterThan(0);
        }
        expect(renderHarnessBlock(BASE_DISPLAY_LOCALE, block)).toBe(
          renderHarnessStopLine({ code: block.code, args: block.args })
        );
      }),
      fuzzParams(300)
    );
  });

  it("the wire swaps the stored line for its rendering and leaves the answer around it", () => {
    fc.assert(
      fc.property(
        stopBlock,
        prose,
        prose,
        fc.constantFrom(...DISPLAY_LOCALES),
        (block, before, after, locale) => {
          if (block.kind !== "stop") return;
          const base = renderHarnessBlock(BASE_DISPLAY_LOCALE, block)!;
          const message = { text: `${before}\n\n${base}\n\n${after}`, harnessBlocks: [block] };
          const out = localizeHarnessBlocksMessage(message, locale) as typeof message;
          if (locale === BASE_DISPLAY_LOCALE) {
            expect(out.text).toBe(message.text);
            return;
          }
          const localized = renderHarnessBlock(locale, block)!;
          expect(out.text).toBe(`${before}\n\n${localized}\n\n${after}`);
        }
      ),
      fuzzParams(300)
    );
  });

  it("garbage blocks on the wire change nothing and throw nothing", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.jsonValue(),
            fc.record({
              kind: fc.constantFrom("stop", "note", "open_work"),
              code: fc.jsonValue(),
              args: fc.jsonValue(),
              items: fc.jsonValue(),
              more: fc.jsonValue()
            })
          ),
          {
            maxLength: 5
          }
        ),
        prose,
        fc.constantFrom(...DISPLAY_LOCALES),
        (blocks, text, locale) => {
          const message = { text, harnessBlocks: blocks };
          expect(() => localizeHarnessBlocksMessage(message, locale)).not.toThrow();
        }
      ),
      fuzzParams(300)
    );
  });
});
