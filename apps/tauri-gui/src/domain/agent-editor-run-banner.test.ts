import { describe, expect, it } from "vitest";
import { editorRunBanner } from "./agent-editor-run-banner.js";

describe("editorRunBanner", () => {
  it("marks a dry run by its origin, with the agent's title", () => {
    expect(
      editorRunBanner({
        origin: { agent: "morning", trigger: "test", dryRun: true },
        agentTitle: "Morning overview"
      })
    ).toEqual({ kind: "dry", agent: "morning", title: "Morning overview" });
  });

  it("calls any other test run a test run, titled by the handle when the agent is unknown", () => {
    expect(
      editorRunBanner({ origin: { agent: "morning", trigger: "test" }, agentTitle: undefined })
    ).toEqual({ kind: "test", agent: "morning", title: "morning" });
  });

  it("shows nothing for other triggers or a chat the user started", () => {
    expect(
      editorRunBanner({ origin: { agent: "morning", trigger: "schedule" }, agentTitle: "x" })
    ).toBeNull();
    expect(editorRunBanner({ origin: undefined, agentTitle: "x" })).toBeNull();
  });
});
