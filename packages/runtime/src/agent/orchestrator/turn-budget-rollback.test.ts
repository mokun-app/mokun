import { describe, expect, it } from "vitest";

import {
  batchWasFullyRefused,
  captureBudgets,
  didOnlyRefuseAndNeverRun,
  callNeverRan,
  rollbackDeniedBudgets,
  rollbackNeverRanReadCounters,
  type RefusalReadableResult
} from "./turn-budget-rollback.js";
import { LoopTurnContext } from "./loop-turn-context.js";

const SHELL_SEARCH_REFUSAL =
  "[✗] [BLOCKED: Workspace file search via shell] Use workspace tools for discovery — not `rg` / `grep` / `find`.";

const REFUSED = { harnessRefusal: true as const };

describe("callNeverRan", () => {
  it("reads the fact the harness stamped, never the text", () => {
    expect(callNeverRan(REFUSED)).toBe(true);
    expect(callNeverRan(REFUSED)).toBe(true);
  });

  it("does not take a tool's own output for a refusal, whatever it starts with", () => {
    // A web page, a file or an MCP server can print any prefix: only the
    // executor's stamp counts.
    expect(callNeverRan({ content: SHELL_SEARCH_REFUSAL } as RefusalReadableResult)).toBe(false);
    expect(callNeverRan({ content: "[permission denied] nope" } as RefusalReadableResult)).toBe(
      false
    );
    expect(callNeverRan(undefined)).toBe(false);
  });
});

describe("batchWasFullyRefused", () => {
  const call = (name: string) => ({
    id: name,
    type: "function" as const,
    function: { name, arguments: "{}" }
  });

  it("is true only when nothing in the batch ran", () => {
    expect(batchWasFullyRefused([call("shell_exec")], [REFUSED])).toBe(true);
  });

  it("is false when any call actually executed", () => {
    expect(batchWasFullyRefused([call("shell_exec"), call("workspace_read")], [REFUSED, {}])).toBe(
      false
    );
  });

  it("is false when a tool's output merely looks like a refusal", () => {
    expect(
      batchWasFullyRefused(
        [call("mcp_srv_fetch")],
        [{ content: SHELL_SEARCH_REFUSAL } as RefusalReadableResult]
      )
    ).toBe(false);
  });

  it("is false for an empty batch", () => {
    expect(batchWasFullyRefused([], [])).toBe(false);
  });
});

describe("a refused batch does not finance its own bypass", () => {
  it("restores the explore streak the refusal had reset", () => {
    // Session c4526560, submit 4: the explore guard blocked two searches, the
    // model reached for `shell_exec` to run the same search, and the harness
    // refused that too. Because a non-explore batch resets the streak to 0, the
    // refusal handed back the streak — so the next search was admitted and the
    // read loop ran on.
    const loopCtx = new LoopTurnContext();
    loopCtx.explore.setTurns(7);
    const entry = captureBudgets(loopCtx);

    // What the pre-guard does for a batch it classifies as non-explore.
    loopCtx.explore.setTurns(0);

    rollbackDeniedBudgets(loopCtx, entry);
    expect(loopCtx.explore.turns).toBe(7);
  });
});

describe("didOnlyRefuseAndNeverRun / rollbackNeverRanReadCounters (M8/M9)", () => {
  const call = (name: string, args = "{}") => ({
    id: name,
    type: "function" as const,
    function: { name, arguments: args }
  });

  it("aliases batchWasFullyRefused", () => {
    expect(didOnlyRefuseAndNeverRun([call("shell_exec")], [REFUSED])).toBe(true);
    expect(didOnlyRefuseAndNeverRun([call("shell_exec")], [{}])).toBe(false);
  });

  it("rolls back filesReadThisSession for refused calls", () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.filesReadThisSession.add("src/a.ts");

    rollbackNeverRanReadCounters(
      loopCtx,
      [
        call("workspace_read", JSON.stringify({ path: "src/a.ts" })),
        call("workspace_ls", JSON.stringify({ path: "src" }))
      ],
      [REFUSED, REFUSED]
    );

    expect(loopCtx.filesReadThisSession.has("src/a.ts")).toBe(false);
  });

  it("does not roll back counters for genuine tool failures", () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.filesReadThisSession.add("src/a.ts");

    rollbackNeverRanReadCounters(
      loopCtx,
      [
        call("workspace_read", JSON.stringify({ path: "src/a.ts" })),
        call("workspace_ls", JSON.stringify({ path: "src" }))
      ],
      [{}, {}]
    );

    expect(loopCtx.filesReadThisSession.has("src/a.ts")).toBe(true);
  });
});
