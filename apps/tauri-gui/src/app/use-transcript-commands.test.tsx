// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { CommandOutcome } from "../application/command-outcome.js";
import { currentToast, dismissToast } from "../application/toast-store.js";
import { useTranscriptCommands } from "./use-transcript-commands.js";

function setup(
  command: (method: string) => Promise<CommandOutcome> = async () => ({
    kind: "done",
    result: { success: true }
  })
) {
  const sendMessage = vi.fn(async () => ({ ok: true as const, queued: false }));
  const store = { sendMessage, command: vi.fn(command) } as unknown as ChatStore;
  const prepareSend = vi.fn(async () => ({ ok: true as const, ids: ["staged-1"] }));
  const settleSend = vi.fn();
  const { result } = renderHook(() =>
    useTranscriptCommands(
      store,
      { focusedSessionId: "s1", stream: { messages: [] } } as unknown as ShellChatView,
      {
        prepareSend,
        settleSend
      }
    )
  );
  return { result, sendMessage, prepareSend, settleSend };
}

describe("useTranscriptCommands", () => {
  it("sends a follow-up directly without the composer's staged attachments", async () => {
    const { result, sendMessage, prepareSend, settleSend } = setup();
    await result.current.sendDirect("yes, go on");
    expect(sendMessage).toHaveBeenCalledWith("yes, go on", {});
    expect(prepareSend).not.toHaveBeenCalled();
    expect(settleSend).not.toHaveBeenCalled();
  });

  it("sends the composer's message with its staged attachments", async () => {
    const { result, sendMessage, settleSend } = setup();
    await result.current.sendMessage("with files");
    expect(sendMessage).toHaveBeenCalledWith("with files", { attachments: ["staged-1"] });
    expect(settleSend).toHaveBeenCalled();
  });

  it("resolves an edit the runtime refused to its reason, and a taken one to null", async () => {
    const refused = setup(async () => ({
      kind: "refused",
      reason: "generation in progress",
      unknown: false
    }));
    expect(await refused.result.current.editUserMessage("m1", "text")).toBe(
      "generation in progress"
    );
    expect(await refused.result.current.regenerateResponse("u", "a")).toBe(
      "generation in progress"
    );
    const taken = setup();
    expect(await taken.result.current.editUserMessage("m1", "text")).toBeNull();
  });

  it("names a refusal without a reason", async () => {
    const { result } = setup(async () => ({ kind: "refused", reason: "", unknown: false }));
    expect(await result.current.editUserMessage("m1", "text")).toBe(
      "The edit could not be applied."
    );
  });

  it("toasts a refused rewind with the runtime's reason and ignores a second click in flight", async () => {
    const toastStore = await import("../application/toast-store.js");
    const showToast = vi
      .spyOn(toastStore, "showToast")
      .mockImplementation(() => undefined as never);
    let release: (outcome: CommandOutcome) => void = () => {};
    const { result } = setup(() => new Promise<CommandOutcome>((resolve) => (release = resolve)));
    const first = result.current.rewindTo("run-1");
    const second = result.current.rewindTo("run-1");
    release({ kind: "refused", reason: "generation in progress - stop it first", unknown: false });
    await Promise.all([first, second]);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith("generation in progress - stop it first", {
      isError: true
    });
    showToast.mockRestore();
  });

  it("writes the clipboard, and says so when it refuses", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      const { result } = setup();
      result.current.copyText("hello");
      expect(writeText).toHaveBeenCalledWith("hello");
      expect(currentToast()).toBeNull();
      vi.stubGlobal("navigator", {
        clipboard: { writeText: () => Promise.reject(new Error("x")) }
      });
      result.current.copyText("hello");
      await waitFor(() => expect(currentToast()?.isError).toBe(true));
    } finally {
      dismissToast();
      vi.unstubAllGlobals();
    }
  });
});
