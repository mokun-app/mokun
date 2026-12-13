import { describe, expect, it } from "vitest";
import { projectToolCallTransitions } from "./tool-call-record.js";

describe("projectToolCallTransitions", () => {
  it("projects idempotent lifecycle transitions into one finished record", () => {
    const records = projectToolCallTransitions([
      { type: "created", id: "call-1", toolName: "workspace_read", arguments: "{}", at: 1 },
      { type: "started", id: "call-1", at: 2 },
      { type: "started", id: "call-1", at: 2 },
      { type: "finished", id: "call-1", result: "contents", at: 3 },
      { type: "finished", id: "call-1", result: "duplicate", at: 4 }
    ]);
    expect(records).toEqual([
      {
        id: "call-1",
        toolName: "workspace_read",
        arguments: "{}",
        status: "finished",
        createdAt: 1,
        startedAt: 2,
        finishedAt: 3,
        result: "contents"
      }
    ]);
  });

  it("keeps cancellation terminal across duplicate and late result transitions", () => {
    const records = projectToolCallTransitions([
      { type: "created", id: "call-cancel", toolName: "run_analysis", arguments: "{}", at: 1 },
      { type: "started", id: "call-cancel", at: 2 },
      {
        type: "cancelled",
        id: "call-cancel",
        result: "Stopped by user",
        error: "Stopped by user",
        at: 3
      },
      {
        type: "cancelled",
        id: "call-cancel",
        result: "duplicate cancellation",
        at: 4
      },
      { type: "finished", id: "call-cancel", result: "late result", at: 5 }
    ]);

    expect(records).toEqual([
      {
        id: "call-cancel",
        toolName: "run_analysis",
        arguments: "{}",
        status: "cancelled",
        createdAt: 1,
        startedAt: 2,
        finishedAt: 3,
        result: "Stopped by user",
        error: "Stopped by user"
      }
    ]);
  });

  it("does not invent a record when transitions arrive without creation", () => {
    expect(
      projectToolCallTransitions([{ type: "finished", id: "missing", result: "nope", at: 1 }])
    ).toEqual([]);
  });
});
