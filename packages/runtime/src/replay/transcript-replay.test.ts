import { describe, expect, it } from "vitest";

import { contentChunk, finishChunk, runTranscriptReplay } from "./transcript-replay.js";

describe("runTranscriptReplay", () => {
  it("completes a minimal no-tool scripted turn", async () => {
    const { finalText, gateway, orchestrator } = await runTranscriptReplay({
      userMessage: "Say hi",
      turns: [[contentChunk("Hi!"), finishChunk()]]
    });

    expect(finalText).toContain("Hi!");
    expect(gateway.consumedTurns).toBe(1);
    expect(orchestrator.getTurnPhase()).toBe("completed");
  });
});
