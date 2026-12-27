import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import type { ChatStore } from "../application/chat-store.js";
import { commandOutcomeOf } from "../application/command-outcome.js";

const saveTextFile = vi.fn(async (_request: unknown) => "saved" as const);
vi.mock("../infrastructure/export/download-file.js", () => ({ saveTextFile }));

const { exportSessionCommand } = await import("./export-session-command.js");

function store(result: unknown): ChatStore {
  return {
    command: vi.fn(async () => commandOutcomeOf({ kind: "ok", result } as ExecuteOutcome))
  } as unknown as ChatStore;
}

afterEach(() => saveTextFile.mockClear());

describe("exportSessionCommand", () => {
  it.each([
    ["markdown", "chat.md", "text/markdown; charset=utf-8"],
    ["html", "chat.html", "text/html; charset=utf-8"],
    ["json", "chat.json", "application/json; charset=utf-8"]
  ] as const)(
    "saves the runtime's %s export under its name",
    async (format, filename, mimeType) => {
      const chatStore = store({ success: true, filename, content: "body", mimeType });
      const result = await exportSessionCommand(chatStore, format);
      expect(chatStore.command).toHaveBeenCalledWith("exportSession", { format });
      expect(saveTextFile).toHaveBeenCalledWith({ filename, content: "body", mimeType });
      expect(result).toEqual({ ok: true, filename });
    }
  );

  it.each(["markdown", "html", "json", "pdf"] as const)(
    "reports the runtime's refusal for %s and saves nothing",
    async (format) => {
      const chatStore = store({ success: false, error: "Session not found" });
      const result = await exportSessionCommand(chatStore, format);
      expect(saveTextFile).not.toHaveBeenCalled();
      expect(result).toEqual({ ok: false, error: "Session not found" });
    }
  );

  it("names the failure itself when the answer carries no file", async () => {
    const result = await exportSessionCommand(store({ success: true }), "markdown");
    expect(saveTextFile).not.toHaveBeenCalled();
    expect(result).toEqual({ ok: false, error: "Export failed" });
  });
});
