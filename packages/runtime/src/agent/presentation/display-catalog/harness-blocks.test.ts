import { describe, expect, it } from "vitest";

import type { HarnessTextBlock } from "../../agent-store-types.js";
import { formatOpenWorkAcceptedNote } from "../../done-arbitration.js";
import {
  renderHarnessStopLine,
  type HarnessStopArgs,
  type LiveHarnessStopCode
} from "../../harness-stop.js";
import { DISPLAY_LOCALES } from "../display-locale.js";
import { localizeWireMessages } from "../localize-wire.js";
import { localizeHarnessBlocksMessage, renderHarnessBlock } from "./harness-blocks.js";

/** One sample per live stop, every stream cause included. */
const STOPS: ReadonlyArray<[LiveHarnessStopCode, HarnessStopArgs]> = [
  ["verification_failing", { attempts: 1 }],
  ["deliverable_partial", { retries: 2 }],
  ["project_hook", {}],
  ["max_turns", { maxTurns: 40 }],
  ["stream_recovery_exhausted", { cause: "tool_call_output" }],
  ["stream_recovery_exhausted", { cause: "repetitive_output" }],
  ["stream_recovery_exhausted", { cause: "forbidden_write_paths" }],
  ["stream_recovery_exhausted", { cause: "fabricated_tool_results" }],
  ["stream_recovery_exhausted", { cause: "tool_call_json" }],
  ["stream_recovery_exhausted", { cause: "context_window_full" }],
  ["stream_recovery_exhausted", { cause: "provider_transport" }],
  ["stream_recovery_exhausted", { cause: "provider_rate_limit" }],
  ["stream_recovery_exhausted", { cause: "provider_rejection" }],
  ["stream_recovery_exhausted", { cause: "cutoff_calls", tool: "workspace_write" }],
  ["stream_recovery_exhausted", { cause: "truncated_writes", path: "src/a.ts" }],
  ["stream_recovery_exhausted", { cause: "truncated_writes" }],
  ["repeated_tool_call", { limit: 3, tool: "workspace_read" }],
  ["repeated_tool_call", { limit: 3 }],
  ["reasoning_cycle", { limit: 4 }],
  ["empty_responses", { count: 3 }],
  ["guard_rejections", { limit: 16 }],
  ["tool_failures", { failures: 5, attempts: 3 }],
  ["tool_surface_miss", { tools: "web_fetch" }]
];

const OTHER_LOCALES = DISPLAY_LOCALES.filter((locale) => locale !== "en");

describe("harness block catalog", () => {
  it("renders the base stop line as the canonical one", () => {
    for (const [code, args] of STOPS) {
      expect(renderHarnessBlock("en", { kind: "stop", code, args })).toBe(
        renderHarnessStopLine({ code, args })
      );
    }
  });

  it("carries every live stop in every catalog language, with its values", () => {
    for (const locale of OTHER_LOCALES) {
      for (const [code, args] of STOPS) {
        const line = renderHarnessBlock(locale, { kind: "stop", code, args }) ?? "";
        const base = renderHarnessStopLine({ code, args });
        expect(line, `${locale} ${code}`).toBeTruthy();
        expect(line, `${locale} ${code}`).not.toBe(base);
        for (const value of Object.values(args)) {
          if (typeof value === "number" || value !== args.cause) {
            expect(line, `${locale} ${code} ${value}`).toContain(String(value));
          }
        }
      }
    }
  });

  it("renders nothing for a stop without its values or a retired stop", () => {
    for (const locale of DISPLAY_LOCALES) {
      expect(
        renderHarnessBlock(locale, { kind: "stop", code: "max_turns", args: {} })
      ).toBeUndefined();
      expect(
        renderHarnessBlock(locale, { kind: "stop", code: "task_budget", args: {} })
      ).toBeUndefined();
    }
  });

  it("renders the still-open note with status labels and the rest counted", () => {
    const block: HarnessTextBlock = {
      kind: "open_work",
      items: [{ status: "pending", content: "Wire the HUD" }],
      more: 2
    };
    expect(renderHarnessBlock("en", block)).toBe(
      "**Still open after this answer:**\n- [pending] Wire the HUD\n- …and 2 more"
    );
    expect(renderHarnessBlock("de", block)).toBe(
      "**Nach dieser Antwort noch offen:**\n- [offen] Wire the HUD\n- …und 2 weitere"
    );
    for (const locale of OTHER_LOCALES) {
      expect(renderHarnessBlock(locale, block), locale).toContain("Wire the HUD");
    }
  });
});

describe("harness block localizer on the wire", () => {
  it("still localizes a note stored with enum status names", () => {
    const legacy = "**Still open after this answer:**\n- [in_progress] Wire the HUD";
    const message = {
      id: "a0",
      role: "assistant",
      text: `Done.\n\n---\n\n${legacy}`,
      harnessBlocks: [
        { kind: "open_work", items: [{ status: "in_progress", content: "Wire the HUD" }], more: 0 }
      ]
    };
    const [out] = localizeWireMessages([message], "de") as Array<{ text: string }>;
    expect(out?.text).toContain("[in Arbeit] Wire the HUD");
  });

  const note = formatOpenWorkAcceptedNote([{ status: "in_progress", content: "Wire the HUD" }]);
  const stopLine = renderHarnessStopLine({ code: "max_turns", args: { maxTurns: 40 } })!;
  const answer = {
    id: "a1",
    role: "assistant",
    text: `${stopLine}\n\nPartial work below.\n\n---\n\n${note}`,
    presentation: {
      kind: "answer",
      title: "Answer",
      summary: `${stopLine}\n\nPartial work below.`
    },
    stopCode: "max_turns",
    harnessBlocks: [
      { kind: "stop", code: "max_turns", args: { maxTurns: 40 } },
      { kind: "open_work", items: [{ status: "in_progress", content: "Wire the HUD" }], more: 0 }
    ]
  };

  it("swaps each block in place and leaves the model's own words alone", () => {
    const localized = localizeHarnessBlocksMessage(answer, "de");
    expect(localized.text).toBe(
      `${renderHarnessBlock("de", { kind: "stop", code: "max_turns", args: { maxTurns: 40 } })}\n\nPartial work below.\n\n---\n\n**Nach dieser Antwort noch offen:**\n- [in Arbeit] Wire the HUD`
    );
    expect(localized.presentation).toMatchObject({
      summary: `${renderHarnessBlock("de", { kind: "stop", code: "max_turns", args: { maxTurns: 40 } })}\n\nPartial work below.`
    });
    expect(answer.text.startsWith(stopLine)).toBe(true);
  });

  it("keeps the base language, plain answers and blocks it cannot find untouched", () => {
    expect(localizeHarnessBlocksMessage(answer, "en")).toBe(answer);
    const plain = { id: "a2", role: "assistant", text: "Done." };
    expect(localizeHarnessBlocksMessage(plain, "de")).toBe(plain);
    const rewritten = { ...answer, text: "The answer was edited after commit." };
    expect(localizeHarnessBlocksMessage(rewritten, "ja")).toBe(rewritten);
    const malformed = { ...answer, harnessBlocks: [{ kind: "stop" }, "x", null] };
    expect(localizeHarnessBlocksMessage(malformed, "fr")).toBe(malformed);
  });

  it("shows a note block in the connection's language and keeps the model's text", () => {
    for (const [note, needle] of [
      [{ code: "answer_cut_off" }, undefined],
      [{ code: "shell_tasks_cancelled", count: 2 }, "2"]
    ] as const) {
      const base = renderHarnessBlock("en", { kind: "note", ...note })!;
      const message = {
        id: "a3",
        role: "assistant",
        text: `Partial answer\n\n${base}`,
        harnessBlocks: [{ kind: "note", ...note }]
      };
      for (const locale of OTHER_LOCALES) {
        const localized = renderHarnessBlock(locale, { kind: "note", ...note })!;
        expect(localized, `${locale} ${note.code}`).not.toBe(base);
        if (needle) expect(localized).toContain(needle);
        expect(localizeHarnessBlocksMessage(message, locale).text).toBe(
          `Partial answer\n\n${localized}`
        );
      }
    }
  });

  it("is registered for every connection's state", () => {
    const [localized] = localizeWireMessages([answer], "zh-Hans");
    expect(localized).toMatchObject({ text: expect.stringContaining("已达到最大轮次数（40）。") });
  });
});
