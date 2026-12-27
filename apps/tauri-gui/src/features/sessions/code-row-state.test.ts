import { describe, expect, it } from "vitest";
import {
  NO_WORKSPACE_RUNTIMES,
  codeFrontState,
  codeRowState,
  type CodeProjectNode
} from "./code-project-tree.js";

const front = { id: "a" } as CodeProjectNode;
const unlisted = { runtimes: NO_WORKSPACE_RUNTIMES, activeSessions: null };

describe("the row of the folder in front", () => {
  it("loads only while its runtime is on the way", () => {
    const connecting = codeFrontState({ connection: "connecting" });
    expect(codeRowState(front, "a", { ...unlisted, frontState: connecting })).toEqual({
      quiet: null,
      loading: true
    });
  });

  it("says that it failed instead of loading for ever", () => {
    const failed = codeFrontState({ connection: "failed" });
    expect(codeRowState(front, "a", { ...unlisted, frontState: failed })).toEqual({
      quiet: "failed",
      loading: false
    });
  });

  it("says asleep after it was put to sleep", () => {
    const slept = codeFrontState({ connection: "stopped", asleep: true });
    expect(codeRowState(front, "a", { ...unlisted, frontState: slept })).toEqual({
      quiet: "asleep",
      loading: false
    });
  });
});
