// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { chatChanges, giveBackComments } from "../application/changes-review.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { CommandOutcome } from "../application/command-outcome.js";
import { composerDraftOf, keepComposerDraft } from "../application/composer-drafts.js";
import { currentToast, dismissToast } from "../application/toast-store.js";
import type { AskAboutChangedFiles } from "./use-changed-files-prompt.js";
import { useTranscriptCommands } from "./use-transcript-commands.js";

const answered = (result: unknown): ExecuteOutcome => ({ kind: "ok", result }) as ExecuteOutcome;

function setup(
  command: (method: string) => Promise<CommandOutcome> = async () => ({
    kind: "done",
    result: { success: true }
  }),
  restore: { executeRaw?: ChatStore["executeRaw"]; ask?: AskAboutChangedFiles } = {}
) {
  const sendMessage = vi.fn(async () => ({ ok: true as const, queued: false }));
  const { executeRaw, ask = async () => null } = restore;
  const store = {
    sendMessage,
    command: vi.fn(command),
    executeRaw,
    getSnapshot: () => ({ focusedSessionId: "s1" })
  } as unknown as ChatStore;
  const prepareSend = vi.fn(async () => ({ ok: true as const, ids: ["staged-1"] }));
  const settleSend = vi.fn();
  const { result } = renderHook(() =>
    useTranscriptCommands(
      store,
      { focusedSessionId: "s1", stream: { messages: [] } } as unknown as ShellChatView,
      {
        prepareSend,
        settleSend
      },
      ask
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

  it("takes the chat's comments along and gives them back when the message was refused", async () => {
    const place = { path: "src/a.ts", line: 4, kind: "added" as const, code: "x" };
    const { result, sendMessage } = setup();
    giveBackComments("s1", [{ id: 1, place, text: "Shorter" }]);
    sendMessage.mockResolvedValueOnce({ ok: false, queued: false } as never);
    await result.current.sendMessage("");
    expect(sendMessage).toHaveBeenLastCalledWith(
      "",
      expect.objectContaining({ codeComments: [{ ...place, text: "Shorter" }] })
    );
    expect(chatChanges("s1").comments).toHaveLength(1);
    await result.current.sendMessage("please");
    expect(chatChanges("s1").comments).toHaveLength(0);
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
    let release: (outcome: ExecuteOutcome) => void = () => {};
    const { result } = setup(undefined, {
      executeRaw: () => new Promise<ExecuteOutcome>((resolve) => (release = resolve))
    });
    const first = result.current.rewindActions.onRewind("run-1");
    const second = result.current.rewindActions.onRewind("run-1");
    release(answered({ success: false, reason: "generation in progress - stop it first" }));
    await Promise.all([first, second]);
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast).toHaveBeenCalledWith("generation in progress - stop it first", {
      isError: true
    });
    showToast.mockRestore();
  });

  it("takes the returned message out of the composer on Undo, unless it was changed", async () => {
    const executeRaw = vi.fn(async () => answered({ success: true, draft: "Make it blue" }));
    const { result } = setup(undefined, { executeRaw });
    await result.current.rewindActions.onRewind("run-1");
    expect(composerDraftOf("s1")).toBe("Make it blue");
    await result.current.rewindActions.onUndoRewind();
    expect(composerDraftOf("s1")).toBe("");
    keepComposerDraft("s1", "Make it blue and wider");
    await result.current.rewindActions.onUndoRewind();
    expect(composerDraftOf("s1")).toBe("Make it blue and wider");
    keepComposerDraft("s1", "");
  });

  describe("a restore over files something else changed", () => {
    const changed = answered({ success: false, reason: "Changed", changedFiles: ["plan.txt"] });

    function restoring(answer: Awaited<ReturnType<AskAboutChangedFiles>>) {
      const executeRaw = vi.fn(async (_method: string, params?: unknown) =>
        (params as { onChanged?: string }).onChanged ? answered({ success: true }) : changed
      );
      const ask = vi.fn(async () => answer);
      return { executeRaw, ask, ...setup(undefined, { executeRaw, ask }) };
    }

    it("runs again with the user's answer", async () => {
      const { result, executeRaw, ask } = restoring("keep");
      await result.current.rewindActions.onRewind("run-1");
      expect(ask).toHaveBeenCalledWith(["plan.txt"], true);
      expect(executeRaw).toHaveBeenLastCalledWith("rewindTo", {
        runId: "run-1",
        onChanged: "keep"
      });
    });

    it("does nothing more after Cancel and shows no failure", async () => {
      const { result, executeRaw } = restoring(null);
      await result.current.rewindActions.onRewind("run-1");
      expect(await result.current.revertCheckpointFile("run-1", "plan.txt")).toBeNull();
      expect(executeRaw).toHaveBeenCalledTimes(2);
      expect(currentToast()).toBeNull();
    });

    it("offers no keep for the undo of a single file", async () => {
      const { result, ask } = restoring("overwrite");
      expect(await result.current.revertCheckpointFile("run-1", "plan.txt")).toBe(true);
      expect(ask).toHaveBeenCalledWith(["plan.txt"], false);
    });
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
