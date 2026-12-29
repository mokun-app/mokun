import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { TurnStepSnapshot } from "../contracts/presentation-types.js";
import { DesignStageLatch } from "./design-stage.js";

const PAGE = "artifacts/studio/studio.html";

function latch(change: boolean): DesignStageLatch {
  return new DesignStageLatch(makeTempDirSync("design-stage-"), change);
}

const drafting = [{ id: "s1", designDraft: { ref: PAGE } }] as unknown as TurnStepSnapshot[];

describe("DesignStageLatch", () => {
  it("moves from preparing to writing to checking and never back", () => {
    const turn = latch(false);
    expect(turn.current([])).toEqual({ stage: "prepare", change: false });
    expect(turn.noteToolCall("workspace_browser_verify", { html_path: PAGE })).toBe(false);
    expect(turn.noteToolCall("workspace_create", { path: PAGE })).toBe(true);
    const writing = turn.current([]);
    expect(writing).toEqual({ stage: "write", change: false });
    expect(turn.current([])).toBe(writing);
    expect(turn.noteToolCall("workspace_browser_verify", { html_path: PAGE })).toBe(true);
    expect(turn.noteToolCall("workspace_replace", { path: PAGE })).toBe(false);
    expect(turn.current(drafting)).toEqual({ stage: "check", change: false });
  });

  it("counts a streaming page draft as writing", () => {
    expect(latch(true).current(drafting)).toEqual({ stage: "write", change: true });
  });

  it("shows nothing before the first write of a design that has a page", () => {
    const turn = latch(true);
    expect(turn.current([])).toBeUndefined();
    turn.noteToolCall("workspace_read", { path: PAGE });
    expect(turn.current([])).toBeUndefined();
    turn.noteToolCall("workspace_replace", { path: PAGE });
    expect(turn.current([])).toEqual({ stage: "write", change: true });
  });

  it.each([
    ["workspace_read", { path: PAGE }],
    ["workspace_create", { path: "artifacts/studio/notes.md" }],
    ["workspace_create", { path: "src/page.html" }]
  ])("%s %o writes no page", (tool, args) => {
    expect(latch(false).noteToolCall(tool, args)).toBe(false);
  });

  it("counts the artifact frontdoor and the append", () => {
    expect(latch(false).noteToolCall("artifact", { action: "create", path: PAGE })).toBe(true);
    expect(latch(false).noteToolCall("workspace_append", { path: PAGE })).toBe(true);
  });
});
