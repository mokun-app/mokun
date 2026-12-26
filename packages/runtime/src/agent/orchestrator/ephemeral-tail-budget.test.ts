import { describe, expect, it } from "vitest";

import {
  beginRunControls,
  setRunControl,
  setStructuredRunControl,
  withRunControls
} from "./run-controls.js";
import {
  clampRankedRunControlsToByteBudget,
  EPHEMERAL_TAIL_BYTE_BUDGET
} from "./run-control-pressure.js";
import { controlBytesWrittenThisTurn, controlWriteBytes } from "./run-control-delivery.js";
import { appendEphemeralTails } from "./phases/assemble-request-tails.js";
import type { RunControlEntry } from "./phases/run-control-types.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { RunHandleState } from "./host-run-state.js";
import { SubmitInputState } from "./host-submit-input-state.js";
import type { RunControlKey } from "./run-control-keys.js";

/** A key outside the product list, for tests of the plane itself. */
const testKey = (name: string): RunControlKey => name as RunControlKey;

function runHandles(loopCtx: LoopTurnContext, canary: string): RunHandleState {
  const run = new RunHandleState();
  run.beginControls(canary);
  run.attachLoopCtx(loopCtx);
  return run;
}

type Host = Parameters<typeof setRunControl>[0];

/** Model history the served controls are written into (`run-control-delivery.ts`). */
function controlHistory() {
  const messages: Array<{ role: string; content?: unknown }> = [];
  return {
    getHistory: () => messages,
    addMessage: (message: { role: string; content?: unknown }) => {
      messages.push(message);
    }
  };
}

const makeHost = (): Host =>
  ({
    activeRunControls: new Map<string, RunControlEntry>(),
    run: runHandles(new LoopTurnContext(), "cx-test-canary"),
    controlDeliveries: new Map(),
    submitInput: new SubmitInputState(),
    history: controlHistory()
  }) as unknown as Host;

function entry(content: string): RunControlEntry {
  return {
    control: { kind: "control", content, source: "run-control" },
    message: { role: "system", content },
    timesServed: 0
  };
}

describe("ephemeral tail byte budget", () => {
  it("keeps a ranked list under the budget by dropping auto-keyed / large first", () => {
    const stable = entry("[PROJECT CONTRACTS] " + "keep.".repeat(40));
    const fatAuto = entry("scaffold noise ".repeat(100));
    const volatile = entry("## SESSION CONTEXT (harness)\n" + "turn.".repeat(80));
    const ranked: Array<[string, RunControlEntry]> = [
      ["contracts", stable],
      ["context:0", fatAuto],
      ["session-manifest", volatile]
    ];
    const before = ranked.reduce((n, [, e]) => n + String(e.message.content).length, 0);
    expect(before).toBeGreaterThan(EPHEMERAL_TAIL_BYTE_BUDGET);

    const { kept, droppedKeys } = clampRankedRunControlsToByteBudget(ranked);
    const after = kept.reduce((n, [, e]) => n + String(e.message.content).length, 0);
    expect(after).toBeLessThanOrEqual(EPHEMERAL_TAIL_BYTE_BUDGET);
    expect(droppedKeys).toContain("context:0");
    expect(kept.map(([k]) => k)).toContain("contracts");
  });

  it("withRunControls defers over-budget controls and serves a clamped tail", () => {
    const host = makeHost();
    setRunControl(host, testKey("contracts"), "[PROJECT CONTRACTS] " + "stable.".repeat(30));
    for (let i = 0; i < 6; i++) {
      setRunControl(host, testKey(`post-effect:${i}`), `scaffold block ${i} ` + "x".repeat(500));
    }
    const rawBytes = [...host.activeRunControls.values()].reduce(
      (n, e) => n + String(e.message.content ?? "").length,
      0
    );
    expect(rawBytes).toBeGreaterThan(EPHEMERAL_TAIL_BYTE_BUDGET);

    const served = withRunControls(host, []);
    const servedBytes = served.reduce((n, m) => n + String(m.content ?? "").length, 0);
    expect(servedBytes).toBeLessThanOrEqual(EPHEMERAL_TAIL_BYTE_BUDGET);
    expect(controlBytesWrittenThisTurn(host)).toBeLessThanOrEqual(EPHEMERAL_TAIL_BYTE_BUDGET);
    expect(host.activeRunControls.has("contracts")).toBe(true);
    expect([...host.activeRunControls.keys()].some((key) => key.startsWith("post-effect:"))).toBe(
      true
    );
  });

  it("serves a byte-deferred one-shot after the attachment identity retires", () => {
    const host = makeHost();
    setRunControl(
      host,
      testKey("attachment-evidence:current"),
      "[ATTACHMENT_EVIDENCE]\n" + "i".repeat(1_100),
      { oneShot: true }
    );
    setRunControl(host, testKey("post-effect:deferred"), "[TOOL CONTEXT] " + "d".repeat(1_100), {
      oneShot: true
    });

    const first = withRunControls(host, []);
    expect(first).toHaveLength(1);
    expect(String(first[0]?.content)).toContain("[ATTACHMENT_EVIDENCE]");
    expect(host.activeRunControls.has("post-effect:deferred")).toBe(true);

    const second = withRunControls(host, []);
    expect(second).toHaveLength(1);
    expect(String(second[0]?.content)).toContain("[TOOL CONTEXT]");
    expect(host.activeRunControls.has("post-effect:deferred")).toBe(false);
  });

  it("admits an optional block larger than the whole budget once, alone", () => {
    const oversized = entry("[ACTIVE SKILL TURN DIRECTIVES]\n" + "v".repeat(2_300));
    const small = entry("[TOOL CONTEXT] " + "s".repeat(200));
    const { kept, droppedKeys, oversizedKey } = clampRankedRunControlsToByteBudget([
      ["context:0", oversized],
      ["post-effect:1", small]
    ]);
    expect(oversizedKey).toBe("context:0");
    expect(kept.map(([key]) => key)).toEqual(["context:0"]);
    expect(droppedKeys).toEqual(["post-effect:1"]);
  });

  it("serves an oversized submit-context block once, then its deferred competitors", () => {
    // Design eval 2026-10-09: a 2.3 kB skill-directive block (`context:0`) was
    // deferred on every turn of both submits and never reached the model.
    const host = makeHost();
    const directives = "[ACTIVE SKILL TURN DIRECTIVES]\n" + "visual variant rule. ".repeat(115);
    expect(Buffer.byteLength(directives, "utf8")).toBeGreaterThan(EPHEMERAL_TAIL_BYTE_BUDGET);
    beginRunControls(host, [{ role: "system", content: directives }]);
    setRunControl(host, testKey("post-effect:note"), "[TOOL CONTEXT] " + "n".repeat(300), {
      oneShot: true
    });

    const first = withRunControls(host, []);
    expect(first).toHaveLength(1);
    expect(String(first[0]?.content)).toContain("[ACTIVE SKILL TURN DIRECTIVES]");
    expect(host.activeRunControls.has("post-effect:note")).toBe(true);

    // Already written: it costs this turn nothing, is not written again, and
    // no longer crowds the waiting control out.
    const second = withRunControls(host, first);
    const appended = second.slice(first.length);
    expect(appended).toHaveLength(1);
    expect(String(appended[0]?.content)).toContain("[TOOL CONTEXT]");
    expect(host.activeRunControls.has("post-effect:note")).toBe(false);

    const third = withRunControls(host, second);
    expect(third).toEqual(second);
  });

  it("charges a control's UTF-8 bytes, and nothing once history holds it", () => {
    const host = makeHost();
    const message = { role: "system" as const, content: "[TOOL CONTEXT] " + "ä".repeat(100) };
    const control = { key: "post-effect:note", message, commanding: false };
    expect(controlWriteBytes(host, control)).toBe(Buffer.byteLength(message.content, "utf8"));

    setRunControl(host, testKey("post-effect:note"), message.content);
    const held = host.activeRunControls.get("post-effect:note")!;
    withRunControls(host, []);
    const written = Buffer.byteLength(String(held.message.content), "utf8");
    expect(controlBytesWrittenThisTurn(host)).toBe(written);
    expect(controlWriteBytes(host, { ...control, message: held.message })).toBe(0);
  });

  it("weighs the tail extras against the controls written this turn, not against held ones", () => {
    const host = Object.assign(makeHost(), {
      acc: { inbandTools: [] },
      registry: { get: (name: string) => (name === "update_todo_list" ? {} : undefined) },
      owner: {
        getTodos: () => [{ status: "in_progress", content: "t".repeat(900) }],
        getActiveTodoObligationEpochId: undefined
      }
    }) as unknown as Parameters<typeof appendEphemeralTails>[0] & Host;
    const input = { researchOnlyTurn: false } as Parameters<typeof appendEphemeralTails>[1];
    setRunControl(host, testKey("contracts"), "[PROJECT CONTRACTS] " + "stable.".repeat(230));

    const first = withRunControls(host, []);
    expect(first).toHaveLength(1);
    expect(appendEphemeralTails(host, input, first)).toEqual(first);

    host.run.activeLoopCtx!.output.beginTurn();
    const second = withRunControls(host, first);
    expect(second).toEqual(first);
    expect(appendEphemeralTails(host, input, second)).toHaveLength(2);
  });

  it("does not drop when the arbitrated tail already fits", () => {
    const host = makeHost();
    setRunControl(host, testKey("hint"), "[TOOL CONTEXT] short");
    expect(withRunControls(host, []).length).toBe(1);
    expect(host.activeRunControls.has("hint")).toBe(true);
  });

  it("keeps collapsed attachment context when byte pressure requires a drop", () => {
    const attachmentContext = entry(
      [
        "[TURN CONTROL CONTEXT]",
        "[DOC_CONTEXT]",
        `path=uploads/new-chat/current/${"x".repeat(1_150)}.csv`,
        "[ATTACHMENT_EVIDENCE]",
        "call run_analysis directly"
      ].join("\n\n")
    );
    const ordinaryContext = entry("[TASK TRACKER]\n" + "n".repeat(1_000));
    const ranked: Array<[string, RunControlEntry]> = [
      ["context:0", attachmentContext],
      ["task-nudge", ordinaryContext]
    ];
    const before = ranked.reduce((n, [, e]) => n + String(e.message.content).length, 0);
    expect(before).toBeGreaterThan(EPHEMERAL_TAIL_BYTE_BUDGET);

    const { kept, droppedKeys } = clampRankedRunControlsToByteBudget(ranked);
    expect(droppedKeys).toEqual(["task-nudge"]);
    expect(kept.map(([key]) => key)).toEqual(["context:0"]);
    expect(String(kept[0]?.[1].message.content)).toContain("[ATTACHMENT_EVIDENCE]");
  });

  it("drops non-dominant notes before a dominant recovery when over budget", () => {
    const recovery: RunControlEntry = {
      control: {
        kind: "control",
        content:
          "[RECOVERY MODE: explore_exhausted] You are repeatedly re-reading. " +
          "Required next action: repair_current_file. Exit condition: repair and move on. " +
          "x".repeat(400),
        source: "run-control"
      },
      message: {
        role: "system",
        content:
          "[RECOVERY MODE: explore_exhausted] You are repeatedly re-reading. " +
          "Required next action: repair_current_file. Exit condition: repair and move on. " +
          "x".repeat(400)
      },
      timesServed: 0,
      signal: {
        kind: "recovery",
        priority: 4,
        familyKey: "recovery:RECOVERY MODE: explore_exhausted",
        dominant: true
      }
    };
    const note = entry("[DEPENDENCY POLICY] " + "pin.".repeat(400));
    note.signal = {
      kind: "informational_note",
      priority: 0,
      familyKey: "informational_note:deps",
      dominant: false
    };
    const ranked: Array<[string, RunControlEntry]> = [
      ["recovery-mode", recovery],
      ["deps", note]
    ];
    const before = ranked.reduce((n, [, e]) => n + String(e.message.content).length, 0);
    expect(before).toBeGreaterThan(EPHEMERAL_TAIL_BYTE_BUDGET);

    const { kept, droppedKeys } = clampRankedRunControlsToByteBudget(ranked);
    expect(droppedKeys).toContain("deps");
    expect(kept.map(([k]) => k)).toContain("recovery-mode");
  });

  it("keeps a 1.7 kB attachment and a 0.5 kB dominant recovery together", () => {
    const attachment = entry("[ATTACHMENT_EVIDENCE]\n" + "i".repeat(1_700));
    const recovery: RunControlEntry = {
      ...entry("[RECOVERY MODE: write_recovery] Required next action: repair. " + "r".repeat(400)),
      signal: {
        kind: "recovery",
        priority: 4,
        familyKey: "recovery:RECOVERY MODE: write_recovery",
        dominant: true
      }
    };
    const note = entry("[DEPENDENCY POLICY] " + "n".repeat(800));
    note.signal = {
      kind: "informational_note",
      priority: 0,
      familyKey: "informational_note:deps",
      dominant: false
    };
    const ranked: Array<[string, RunControlEntry]> = [
      ["attachment-evidence:current", attachment],
      ["recovery-mode", recovery],
      ["deps", note]
    ];
    const { kept, droppedKeys, exceededSoftBudget, mandatoryBytes } =
      clampRankedRunControlsToByteBudget(ranked);
    expect(droppedKeys).toEqual(["deps"]);
    expect(kept.map(([key]) => key)).toEqual(["attachment-evidence:current", "recovery-mode"]);
    expect(exceededSoftBudget).toBe(true);
    expect(mandatoryBytes).toBeGreaterThan(EPHEMERAL_TAIL_BYTE_BUDGET);
  });

  it("keeps multiple attachment blocks plus a safety block", () => {
    const first = entry("[ATTACHMENT_EVIDENCE]\nfile a\n" + "a".repeat(900));
    const second = entry("[ATTACHMENT_EVIDENCE]\nfile b\n" + "b".repeat(900));
    const safety: RunControlEntry = {
      ...entry("[BLOCKED: path_boundary] Required next action: stay in workspace."),
      signal: {
        kind: "safety_block",
        priority: 5,
        familyKey: "safety_block:BLOCKED: path_boundary",
        dominant: true
      }
    };
    const { kept, droppedKeys } = clampRankedRunControlsToByteBudget([
      ["attachment-evidence:a", first],
      ["attachment-evidence:b", second],
      ["safety", safety],
      ["note", entry("[TOOL CONTEXT] " + "x".repeat(1_200))]
    ]);
    expect(droppedKeys).toContain("note");
    expect(kept.map(([key]) => key)).toEqual([
      "attachment-evidence:a",
      "attachment-evidence:b",
      "safety"
    ]);
  });

  it("keeps a dominant recovery larger than the soft budget and reports exceedance", () => {
    const recovery: RunControlEntry = {
      ...entry("[RECOVERY MODE: no_mutate] Required next action: mutate. " + "x".repeat(2_200)),
      signal: {
        kind: "recovery",
        priority: 4,
        familyKey: "recovery:RECOVERY MODE: no_mutate",
        dominant: true
      }
    };
    const { kept, droppedKeys, exceededSoftBudget, mandatoryBytes } =
      clampRankedRunControlsToByteBudget([["recovery-mode", recovery]]);
    expect(droppedKeys).toEqual([]);
    expect(kept.map(([key]) => key)).toEqual(["recovery-mode"]);
    expect(exceededSoftBudget).toBe(true);
    expect(mandatoryBytes).toBeGreaterThan(EPHEMERAL_TAIL_BYTE_BUDGET);
  });

  it("renders a dominant recovery minimally before allowing mandatory tail overage", () => {
    const host = makeHost();
    const traceEvents: Array<{
      action?: string;
      mandatoryBytesBeforeCompaction?: number;
      mandatoryBytesAfterCompaction?: number;
      reason?: string;
    }> = [];
    Object.assign(host, {
      traceRecorder: {
        record: (event: (typeof traceEvents)[number]) => traceEvents.push(event)
      }
    });
    setRunControl(
      host,
      testKey("attachment-evidence:current"),
      "[ATTACHMENT_EVIDENCE]\n" + "i".repeat(1_250)
    );
    const evidence = "The checker found a mismatch. ".repeat(30);
    setStructuredRunControl(host, "recovery-mode", {
      kind: "recovery-mode",
      mode: {
        kind: "verification_blocked",
        summary: `Detailed repair context: ${"explanation ".repeat(200)}`,
        requiredNextAction: "fix_verification_failures",
        exitCondition: "the cited check passes after a relevant edit",
        evidenceScope: "the active failing check"
      },
      evidence
    });

    const served = withRunControls(host, []);
    const recovery = String(host.activeRunControls.get("recovery-mode")?.message.content ?? "");
    const servedBytes = served.reduce(
      (total, message) => total + Buffer.byteLength(String(message.content ?? ""), "utf8"),
      0
    );

    expect(servedBytes).toBeLessThanOrEqual(EPHEMERAL_TAIL_BYTE_BUDGET);
    expect(recovery).toContain("Required next action: fix the failing verification check.");
    expect(recovery).toContain("Exit condition: the cited check passes after a relevant edit.");
    expect(recovery.length).toBeLessThan(1_000);
    const budgetEvent = traceEvents.find((event) => event.action === "soft_budget_exceeded");
    expect(budgetEvent?.mandatoryBytesBeforeCompaction).toBeGreaterThan(
      budgetEvent?.mandatoryBytesAfterCompaction ?? 0
    );
    expect(budgetEvent?.mandatoryBytesAfterCompaction).toBeLessThanOrEqual(
      EPHEMERAL_TAIL_BYTE_BUDGET
    );
    expect(budgetEvent?.reason).toContain("compaction_resolved=true");
  });
});
