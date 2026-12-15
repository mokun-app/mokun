import { describe, expect, it } from "vitest";
import {
  defaultKept,
  readCommitOutcome,
  readImportStatus,
  readPreviewOutcome
} from "./import-preview.js";

const memory = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  text: `Line ${id}`,
  flags: { secret: false, past: false },
  defaultKeep: true,
  ...over
});

describe("import preview readers", () => {
  it("reads a preview and keeps flags and defaults", () => {
    const outcome = readPreviewOutcome(
      {
        success: true,
        previewId: "p1",
        app: "chatgpt",
        sorted: true,
        profile: { preferredName: "Ada", aboutUser: "" },
        style: { answerTone: "warm", answerEmoji: false },
        memories: [
          memory("m1"),
          memory("m2", { flags: { secret: true, past: false }, defaultKeep: false }),
          memory("m3", {
            flags: { secret: false, past: true, supersededBy: "m1" },
            date: "2025-03-02",
            defaultKeep: false
          }),
          { nonsense: true }
        ],
        projects: [
          { id: "pr1", name: "Garden", hasInstructions: true, fileCount: 2, conversationCount: 5 }
        ],
        looseConversations: { count: 3, earliest: "2024-01-05" },
        skipped: 1,
        leftOut: { images: 4, files: "many" }
      },
      "failed"
    );
    expect(outcome.kind).toBe("ok");
    if (outcome.kind !== "ok") return;
    expect(outcome.preview.profile).toEqual({ preferredName: "Ada" });
    expect(outcome.preview.memories.map((entry) => entry.id)).toEqual(["m1", "m2", "m3"]);
    expect(outcome.preview.memories[2]).toMatchObject({ past: true, supersededBy: "m1" });
    expect([...defaultKept(outcome.preview.memories)]).toEqual(["m1"]);
    expect(outcome.preview.looseConversations).toEqual({ count: 3, earliest: "2024-01-05" });
    expect(outcome.preview.leftOut).toEqual({ images: 4, files: 0, chats: 0 });
  });

  it("reads a refusal, a cancelled picker and a commit", () => {
    expect(
      readPreviewOutcome({ success: false, code: "unreadable", error: "No file" }, "x")
    ).toEqual({
      kind: "refused",
      error: "No file"
    });
    expect(readPreviewOutcome({ success: false, cancelled: true }, "x")).toEqual({
      kind: "cancelled"
    });
    expect(
      readCommitOutcome(
        { success: true, batchId: "b1", counts: { memories: 2, chats: 4 }, learning: true },
        "x"
      )
    ).toMatchObject({ kind: "ok", committed: { batchId: "b1", learning: true } });
    expect(readCommitOutcome({ success: false, code: "expired", error: "Expired" }, "x")).toEqual({
      kind: "refused",
      error: "Expired"
    });
  });

  it("reads the status with its learning pass", () => {
    const status = readImportStatus({
      batches: [
        { batchId: "b1", app: "claude", createdAt: "2026-12-01T10:00:00Z", counts: { memories: 3 } }
      ],
      learning: { batchId: "b1", done: 2, total: 9 }
    });
    expect(status.batches[0]).toMatchObject({
      app: "claude",
      counts: { memories: 3, projects: 0 }
    });
    expect(status.learning).toEqual({ batchId: "b1", done: 2, total: 9 });
  });
});
