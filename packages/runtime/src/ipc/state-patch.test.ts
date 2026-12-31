import { describe, expect, it } from "vitest";
import { diagnoseFullStateFallback, lightweightPatch } from "./state-patch.js";
import type { StateSnapshot } from "./state-snapshot-types.js";

// Shared like the production snapshot's identity-stable fields: a fresh equal
// object per call would read as a change.
const NO_ROWS: unknown[] = [];
const NO_TOOLS = { visibleToolNames: [] };

function snapshot(overrides: Record<string, unknown> = {}): StateSnapshot {
  return {
    runtimeInstanceId: "test-runtime",
    sessionId: "s1",
    messages: [],
    generating: false,
    streamingText: null,
    liveTurnPresentation: null,
    providerCatalogStatus: NO_ROWS,
    connectedProviders: NO_ROWS,
    mcpConnected: 0,
    mcpTotal: 0,
    activeTodoObligationEpochId: null,
    toolDiagnostics: NO_TOOLS,
    attachments: NO_ROWS,
    maxContextTokens: 8192,
    contextWindowSource: "assumed",
    workspaceSummary: "",
    ...overrides
  } as unknown as StateSnapshot;
}

describe("status fields travel as a patch, not a full frame", () => {
  const row = {
    provider: "local-server",
    isDefault: true,
    state: "unreachable",
    modelCount: 0,
    catalogFetchedAt: null,
    lastCheckedAt: 1_700_000_000_000,
    lastError: "connection refused",
    nextRetryAt: null
  };
  const diagnostics = { visibleToolNames: ["notes_read", "notes_write"] };
  const attachment = { id: "att-1", label: "notes.txt", originalPath: null };

  const changes: Array<[string, unknown]> = [
    ["providerCatalogStatus", [row]],
    [
      "connectedProviders",
      [
        {
          provider: "ollama",
          label: "Ollama",
          kind: "local",
          enabledModelCount: 2,
          credential: "notRequired",
          isLive: true
        }
      ]
    ],
    ["mcpConnected", 2],
    ["mcpTotal", 3],
    ["activeTodoObligationEpochId", "epoch-1"],
    ["toolDiagnostics", diagnostics],
    ["attachments", [attachment]],
    ["maxContextTokens", 32_768],
    ["contextWindowSource", "discovered"],
    ["workspaceSummary", "A small notes app with two screens."],
    ["chatThinkingEffective", "high"]
  ];

  it.each(changes)("a changed %s yields a patch carrying exactly that key", (key, value) => {
    const previous = snapshot();
    const next = snapshot({ [key]: value });
    expect(lightweightPatch(previous, next)).toEqual({ [key]: value });
    expect(diagnoseFullStateFallback(previous, next).reason).not.toBe("unpatchable_field");
  });

  it.each(changes)("a cleared %s yields null for that key", (key, value) => {
    const previous = snapshot({ [key]: value });
    const next = snapshot({ [key]: undefined });
    expect(lightweightPatch(previous, next)).toEqual({ [key]: null });
  });

  it("an equal value kept by reference patches nothing", () => {
    const previous = snapshot({ toolDiagnostics: diagnostics, providerCatalogStatus: [row] });
    const next = snapshot({
      toolDiagnostics: diagnostics,
      providerCatalogStatus: previous.providerCatalogStatus
    });
    expect(lightweightPatch(previous, next)).toEqual({});
  });

  it("a status change beside a transcript append stays one patch", () => {
    const user = { id: "m1", order: 1, role: "user", text: "hi", createdAt: 1 };
    const previous = snapshot();
    const next = snapshot({ messages: [user], mcpConnected: 1 });
    expect(lightweightPatch(previous, next)).toEqual({
      messagesDelta: { upsert: [user] },
      mcpConnected: 1
    });
  });
});

describe("rows a client paged in below the wire window", () => {
  const rows = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, i) => ({ id: `m${from + i}`, order: from + i }));
  const all = rows(0, 200);
  const before = snapshot({ messages: all.slice(-120), transcriptOlderAvailable: true });
  const patchTo = (transcript: Array<{ id: string; order: number }>) =>
    lightweightPatch(
      before,
      snapshot({
        messages: transcript.slice(-120),
        transcriptOlderAvailable: transcript.length > 120
      }),
      {
        previous: { text: null, reasoning: null, transcript: all },
        next: { text: null, reasoning: null, transcript }
      }
    );

  it("are removed by a rewind that reaches past the window", () => {
    const notice = { id: "restored", order: 200 };
    const removed = patchTo([...rows(0, 30), notice])?.messagesDelta?.removeIds;
    expect(new Set(removed)).toEqual(new Set(rows(30, 200).map((row) => row.id)));
  });

  it("stay when the window only moved on", () => {
    expect(patchTo([...all, ...rows(200, 205)])?.messagesDelta?.removeIds).toBeUndefined();
  });
});
