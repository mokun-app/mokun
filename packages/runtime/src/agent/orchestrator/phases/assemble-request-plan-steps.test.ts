import { describe, expect, it, vi } from "vitest";

import { PLAN_STEPS_NOTICE, type ApprovalMode } from "../../../permissions/approval-mode.js";
import type { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import { refreshTurnRunControls } from "./assemble-request.js";

/** Whether the request number `turnCount` of a run carries the line about the old plan's steps. */
function served(mode: ApprovalMode, status: string, turnCount: number): boolean {
  const setRunControl = vi.fn();
  refreshTurnRunControls(
    {
      activeRunControls: new Map(),
      setRunControl,
      registry: { all: () => [], get: () => ({}) },
      owner: {
        getApprovalMode: () => mode,
        getTodos: () => [{ id: "1", content: "Move the timetable", status }]
      }
    } as unknown as Parameters<typeof refreshTurnRunControls>[0],
    { responseMode: "chat", output: { turnCount } } as unknown as LoopTurnContext
  );
  return setRunControl.mock.calls.some(([, content]) => content === PLAN_STEPS_NOTICE);
}

describe("a plan that is changed", () => {
  it("is asked for its steps again with the message that changes it", () => {
    expect(served("plan", "pending", 1)).toBe(true);
    expect(served("plan", "pending", 2)).toBe(false);
  });

  it("is not where the list has no open step or the chat does not plan", () => {
    expect(served("plan", "completed", 1)).toBe(false);
    expect(served("accept-edits", "pending", 1)).toBe(false);
  });
});
