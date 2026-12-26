import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseFiniteCost,
  parseProviderUsageReport,
  summarizeUsageLedger,
  UsageLedger,
  type UsageLedgerEvent
} from "./usage-ledger.js";
import { makeTempDir } from "@mokun/core/test-support";

function event(
  partial: Partial<UsageLedgerEvent> & Pick<UsageLedgerEvent, "submitId">
): UsageLedgerEvent {
  return {
    kind: "usage",
    sessionId: "s1",
    turn: 1,
    at: 1,
    ...partial
  };
}

describe("usage ledger honesty", () => {
  it("omits currency when usage.cost is missing", () => {
    expect(parseFiniteCost(undefined)).toBeUndefined();
    expect(parseFiniteCost("0.012")).toBeUndefined();
    expect(parseFiniteCost(Number.NaN)).toBeUndefined();
    expect(parseFiniteCost(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(parseFiniteCost(-0.01)).toBeUndefined();
    const view = summarizeUsageLedger([
      event({ submitId: "a", promptTokens: 10, completionTokens: 4 })
    ]);
    expect(view.thisSubmit.costUsd).toBeUndefined();
    expect(view.session.costUsd).toBeUndefined();
    expect(view.session.promptTokens).toBe(10);
  });

  it("shows a finite host cost of 0.012 as provider-reported USD", () => {
    expect(parseFiniteCost(0.012)).toBe(0.012);
    expect(parseFiniteCost(0)).toBe(0);
    const view = summarizeUsageLedger(
      [
        event({
          submitId: "a",
          promptTokens: 10,
          completionTokens: 4,
          costUsd: 0.012
        })
      ],
      "a"
    );
    expect(view.thisSubmit.costUsd).toBe(0.012);
    expect(view.session.costUsd).toBe(0.012);
  });

  it("omits session USD and token totals when turns are mixed", () => {
    const view = summarizeUsageLedger(
      [
        event({
          submitId: "a",
          turn: 1,
          promptTokens: 10,
          completionTokens: 4,
          costUsd: 0.012
        }),
        event({ submitId: "a", turn: 2 })
      ],
      "a"
    );
    expect(view.session.incomplete).toBe(true);
    expect(view.session.incompleteReason).toContain("Incomplete");
    expect(view.session.promptTokens).toBeUndefined();
    expect(view.session.costUsd).toBeUndefined();
    expect(view.thisSubmit.costUsd).toBeUndefined();
    expect(view.thisSubmit.promptTokens).toBeUndefined();
  });

  it("does not invent tokens from a usage object that only has cost", () => {
    expect(parseProviderUsageReport({ cost: 0.05 })).toEqual({ costUsd: 0.05 });
    expect(parseProviderUsageReport({ prompt_tokens: 3, completion_tokens: 1, cost: 0.2 })).toEqual(
      {
        promptTokens: 3,
        completionTokens: 1,
        costUsd: 0.2
      }
    );
  });
});

describe("UsageLedger persistence", () => {
  it("appends turns and reloads the same session without copying a sibling", async () => {
    const root = await makeTempDir("mokun-usage-");
    await mkdir(root, { recursive: true });
    const ledger = new UsageLedger({ persistDir: root });
    ledger.recordTurn({
      sessionId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      submitId: "sub-1",
      usage: { promptTokens: 8, completionTokens: 2, costUsd: 0.01 }
    });
    const sibling = new UsageLedger({ persistDir: root });
    const view = sibling.bindSession("aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
    expect(view.session.eventCount).toBe(1);
    expect(view.session.costUsd).toBe(0.01);
    const raw = await readFile(
      path.join(root, "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.events.jsonl"),
      "utf8"
    );
    expect(raw).toContain("0.01");
  });

  it("skips replay events when loading a mixed session JSONL", async () => {
    const root = await makeTempDir("mokun-usage-mixed-");
    await mkdir(root, { recursive: true });
    const sessionId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const file = path.join(root, `${sessionId}.events.jsonl`);
    await writeFile(
      file,
      [
        JSON.stringify({ type: "trace_header", version: 1, traceId: "t", createdAt: "now" }),
        JSON.stringify({
          kind: "usage",
          sessionId,
          submitId: "sub-1",
          turn: 1,
          at: 1,
          promptTokens: 4,
          completionTokens: 1
        }),
        JSON.stringify({ type: "provider_error", sequence: 1, recordedAt: "now", error: "x" })
      ].join("\n") + "\n"
    );
    const view = new UsageLedger({ persistDir: root }).bindSession(sessionId);
    expect(view.session.eventCount).toBe(1);
    expect(view.session.promptTokens).toBe(4);
  });
});

describe("usage ledger sub-agent turns", () => {
  it("books a sub-agent turn under its id with its own turn count", () => {
    const ledger = new UsageLedger({ persistDir: null });
    ledger.recordTurn({ sessionId: "s1", submitId: "x", usage: { promptTokens: 100 } });
    ledger.recordTurn({
      sessionId: "s1",
      submitId: "x",
      agentId: "Glyph",
      usage: { promptTokens: 40 }
    });
    const view = ledger.recordTurn({
      sessionId: "s1",
      submitId: "x",
      agentId: "Glyph",
      usage: { promptTokens: 60, completionTokens: 5 }
    });
    expect(view.thisSubmit.promptTokens).toBe(200);
    expect(view.thisSubmit.completionTokens).toBe(5);
  });
});
