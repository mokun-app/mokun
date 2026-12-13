import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";

const saveTextFile = vi.fn(async (_request: unknown) => "saved" as const);
vi.mock("../infrastructure/export/download-file.js", () => ({ saveTextFile }));

const { exportSessionCommand } = await import("./export-session-command.js");

function store(result: unknown): ChatStore {
  return {
    executeRaw: vi.fn(async () => ({ kind: "ok", result }))
  } as unknown as ChatStore;
}

afterEach(() => saveTextFile.mockClear());

describe("exportSessionCommand json", () => {
  it("saves the runtime's JSON archive", async () => {
    const chatStore = store({
      success: true,
      filename: "chat.json",
      content: '{"id":"s1"}',
      mimeType: "application/json"
    });
    const result = await exportSessionCommand(chatStore, [], "json");
    expect(chatStore.executeRaw).toHaveBeenCalledWith("exportSession", { format: "json" });
    expect(saveTextFile).toHaveBeenCalledWith({
      filename: "chat.json",
      content: '{"id":"s1"}',
      mimeType: "application/json"
    });
    expect(result).toEqual({ ok: true, filename: "chat.json" });
  });

  it("reports a failure instead of rebuilding the archive locally", async () => {
    const result = await exportSessionCommand(store({ success: false }), [], "json");
    expect(saveTextFile).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Export failed");
  });
});
