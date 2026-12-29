import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { TurnStepSnapshot } from "../contracts/presentation-types.js";
import { DesignStageLatch } from "./design-stage.js";

const PAGE = "artifacts/studio/studio.html";

/** A turn's latch; `existing` is the page the design had before it. */
function latch(existing?: string): DesignStageLatch {
  const root = makeTempDirSync("design-stage-");
  if (existing) {
    fs.mkdirSync(path.dirname(path.join(root, existing)), { recursive: true });
    fs.writeFileSync(path.join(root, existing), "<!doctype html><title>Studio</title>");
  }
  return new DesignStageLatch(root, existing !== undefined);
}

const drafting = [{ id: "s1", designDraft: { ref: PAGE } }] as unknown as TurnStepSnapshot[];

describe("DesignStageLatch", () => {
  it("moves from preparing to writing to checking and never back", () => {
    const turn = latch();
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
    expect(latch(PAGE).current(drafting)).toEqual({ stage: "write", change: true });
  });

  it("builds a page that is new beside the one the design has", () => {
    const written = latch("artifacts/studio/first.html");
    expect(written.current([])).toBeUndefined();
    written.noteToolCall("workspace_create", { path: PAGE });
    expect(written.current([])).toEqual({ stage: "write", change: false });
    written.noteToolCall("workspace_browser_verify", { html_path: PAGE });
    expect(written.current([])).toEqual({ stage: "check", change: false });

    expect(latch("artifacts/studio/first.html").current(drafting)).toEqual({
      stage: "write",
      change: false
    });
  });

  it("shows nothing before the first write of a design that has a page", () => {
    const turn = latch(PAGE);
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
    expect(latch().noteToolCall(tool, args)).toBe(false);
  });

  it("counts the artifact frontdoor and the append", () => {
    expect(latch().noteToolCall("artifact", { action: "create", path: PAGE })).toBe(true);
    expect(latch().noteToolCall("workspace_append", { path: PAGE })).toBe(true);
  });
});
