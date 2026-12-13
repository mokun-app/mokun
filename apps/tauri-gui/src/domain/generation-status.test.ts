import { describe, expect, it } from "vitest";
import {
  generationActiveToolLabel,
  generationIdlePhrase,
  resolveGenerationStatus,
  shuffledPhraseIndex
} from "./generation-status.js";

describe("generation-status", () => {
  it("labels active tools with Swift progressive verbs", () => {
    expect(generationActiveToolLabel("workspace_read", "chat")).toBe("Reading…");
    expect(generationActiveToolLabel("workspace_read", "code")).toBe("Reading the code…");
    expect(generationActiveToolLabel("GIT_PUSH", "code")).toBe("Pushing branch…");
    expect(generationActiveToolLabel("MCP_FETCH", "chat")).toBe("Using a tool…");
  });

  it("cycles idle phrases deterministically for a seed/time pair", () => {
    const first = generationIdlePhrase(1_700_000_000_000, "code");
    const same = generationIdlePhrase(1_700_000_000_000, "code");
    expect(first).toBe(same);
    expect(first.endsWith("…")).toBe(true);
    expect(shuffledPhraseIndex(1_700_000_000_000, 10, 19_991)).toBeGreaterThanOrEqual(0);
  });

  it("themes the idle line by the runtime's submit topic, never by the words", () => {
    const at = 1_700_000_000_000;
    expect(generationIdlePhrase(at, "code", "bug")).toBe(generationIdlePhrase(at, "chat", "bug"));
    expect(generationIdlePhrase(at, "chat", "research")).toBe(generationIdlePhrase(at, "chat"));
    const debug = new Set(
      Array.from({ length: 40 }, (_, i) => generationIdlePhrase(at + i * 5_000, "chat", "bug"))
    );
    const general = new Set(
      Array.from({ length: 40 }, (_, i) => generationIdlePhrase(at + i * 5_000, "chat"))
    );
    expect([...debug].some((phrase) => general.has(phrase))).toBe(false);
  });

  it("resolves prefill, tool, idle, and hidden states", () => {
    expect(
      resolveGenerationStatus({
        generating: true,
        promptProgress: 0.42
      }).kind
    ).toBe("prefill");
    expect(
      resolveGenerationStatus({
        generating: true,
        activeTool: "web_search"
      })
    ).toEqual({ kind: "activeTool", label: "Searching the web…" });
    expect(
      resolveGenerationStatus({
        generating: true,
        streamingText: "answer"
      }).kind
    ).toBe("hidden");
    expect(resolveGenerationStatus({ generating: true }).kind).toBe("whimsicalIdle");
    expect(resolveGenerationStatus({ generating: false }).kind).toBe("hidden");
  });
});
