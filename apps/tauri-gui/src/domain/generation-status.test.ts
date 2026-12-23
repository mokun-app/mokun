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
    expect([...debug].some((phrase) => /stack trace/i.test(phrase))).toBe(false);
    expect(
      [...general].some((phrase) =>
        /inference|tokens|meta-cognition|loading curiosity/i.test(phrase)
      )
    ).toBe(false);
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

describe("generation-status with a live rail header", () => {
  const base = { generating: true, surface: "chat" as const, railLine: true };
  it("leaves thinking, idle and the running call to the header", () => {
    expect(resolveGenerationStatus(base)).toEqual({ kind: "hidden" });
    expect(resolveGenerationStatus({ ...base, activeTool: "web_search" })).toEqual({
      kind: "hidden"
    });
  });

  it("keeps provider wait, compaction and prefill beside the header", () => {
    expect(resolveGenerationStatus({ ...base, generationPhase: "waiting_provider" }).kind).toBe(
      "waitingProvider"
    );
    expect(resolveGenerationStatus({ ...base, generationPhase: "compacting" }).kind).toBe(
      "compacting"
    );
    expect(resolveGenerationStatus({ ...base, promptProgress: 0.3 }).kind).toBe("prefill");
  });

  it("keeps what a person must act on", () => {
    expect(resolveGenerationStatus({ ...base, generationPhase: "awaiting_permission" }).kind).toBe(
      "awaitingPermission"
    );
    expect(resolveGenerationStatus({ ...base, generationPhase: "awaiting_input" }).kind).toBe(
      "awaitingInput"
    );
  });

  it("shows its one idle line before any step exists", () => {
    expect(resolveGenerationStatus({ generating: true, surface: "chat" }).kind).toBe(
      "whimsicalIdle"
    );
  });
});
