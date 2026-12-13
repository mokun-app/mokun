import { describe, expect, it } from "vitest";
import {
  idsOfPlan,
  readKeepAliveOutcome,
  readKeepAlivePlan,
  type KeepAliveCandidate
} from "./agent-keep-alive.js";

const recents: KeepAliveCandidate[] = [
  { id: "a", displayPath: "/work/a", lastOpened: 10 },
  { id: "b", displayPath: "/work/b", lastOpened: 30 },
  { id: "b2", displayPath: "/work/b", lastOpened: 5 }
];

describe("the runtime's keep-alive plan", () => {
  it("decodes keep and dropped paths (plain or as entries) and drops malformed rows", () => {
    expect(
      readKeepAlivePlan({
        success: true,
        plan: { keep: ["/work/b", { path: "/work/a" }, "", 4], dropped: [{ path: "/work/c" }] }
      })
    ).toEqual({ keep: ["/work/b", "/work/a"], dropped: ["/work/c"] });
    expect(readKeepAlivePlan({ success: true, plan: {} })).toEqual({ keep: [], dropped: [] });
  });

  it("is null without a plan or on a failure", () => {
    expect(readKeepAlivePlan({ success: true, workspaces: [] })).toBeNull();
    expect(readKeepAlivePlan({ success: false, plan: { keep: [], dropped: [] } })).toBeNull();
  });

  it("maps the plan's paths to recent ids in the plan's order, once each", () => {
    const plan = { keep: ["/work/b", "/work/a", "/work/b", "/gone"], dropped: [] };
    expect(idsOfPlan(plan, recents)).toEqual(["b", "a"]);
  });
});

describe("the shell's outcome", () => {
  it("reads it tolerantly", () => {
    expect(readKeepAliveOutcome({ running: ["a", 3], failed: ["c"] })).toEqual({
      running: ["a"],
      failed: ["c"]
    });
    expect(readKeepAliveOutcome(null)).toEqual({ running: [], failed: [] });
  });
});
