import { describe, expect, it, vi } from "vitest";
import { runStart, type StartChatPort } from "./start-chat.js";
import { setWorktreePick, worktreePickOf } from "./worktree-picks.js";

function port(over: Partial<StartChatPort> = {}): StartChatPort & { calls: string[] } {
  const calls: string[] = [];
  const note =
    <A extends unknown[], R>(name: string, result: R) =>
    async (..._args: A): Promise<R> => {
      calls.push(name);
      return result;
    };
  return {
    calls,
    createSession: note("create", { sessionId: "new-chat", worktreeError: null }),
    selectModel: note("model", undefined),
    setThinkingMode: note("thinking", undefined),
    attachStaged: note("attach", { failure: null, ids: [] }),
    send: note("send", { ok: true }),
    returnText: () => void calls.push("return"),
    returnUnconfirmed: () => void calls.push("return-unconfirmed"),
    returnFiles: () => undefined,
    report: () => void calls.push("report"),
    hold: (run) => run(),
    ...over
  };
}

describe("runStart", () => {
  it("applies the pick to the new chat before anything is uploaded or sent", async () => {
    const p = port();
    await runStart(p, {
      text: "hi",
      choice: { model: { id: "m", provider: "x" }, thinking: "high" },
      staged: [{ id: "1", label: "a.txt", file: new File(["a"], "a.txt") }]
    });
    expect(p.calls).toEqual(["create", "model", "thinking", "attach", "send"]);
  });

  it("leaves the settings alone when nothing was picked", async () => {
    const p = port();
    await runStart(p, { text: "hi", staged: [] });
    expect(p.calls).toEqual(["create", "send"]);
  });

  it("names the new chat for the model pick and the message", async () => {
    const selectModel = vi.fn(async () => {});
    const send = vi.fn(async () => ({ ok: true }));
    const p = port({ selectModel, send });
    await runStart(p, { text: "hi", choice: { model: { id: "m" } }, staged: [] });
    expect(selectModel).toHaveBeenCalledWith("m", undefined, "new-chat");
    expect(send).toHaveBeenCalledWith("hi", undefined, "new-chat");
  });

  it("sends nothing when no chat was created or the model was refused", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const refused = async (): Promise<never> => {
      throw new Error("refused");
    };
    const request = { text: "hi", choice: { model: { id: "m" } }, staged: [] };
    await expect(runStart(port({ createSession: refused, send }), request)).rejects.toThrow(
      "refused"
    );
    await runStart(port({ selectModel: refused, send }), request);
    expect(send).not.toHaveBeenCalled();
  });

  it("hands text and files to the new chat when the model is refused", async () => {
    const returnText = vi.fn();
    const report = vi.fn();
    const attachStaged = vi.fn(async () => ({ failure: null, ids: ["att-1"] }));
    const send = vi.fn(async () => ({ ok: true }));
    const selectModel = async (): Promise<never> => {
      throw new Error("refused");
    };
    const staged = [{ id: "1", label: "a.txt", file: new File(["a"], "a.txt") }];
    const request = { text: "hi", choice: { model: { id: "m" } }, staged };
    await runStart(port({ selectModel, returnText, attachStaged, send, report }), request);
    expect(returnText).toHaveBeenCalledWith("new-chat", "hi");
    expect(attachStaged).toHaveBeenCalledWith(staged, "new-chat");
    expect(report).toHaveBeenCalledWith("refused");
    expect(send).not.toHaveBeenCalled();
  });

  it("returns a refused message to its chat without the note, and says why", async () => {
    const returnText = vi.fn();
    const returnUnconfirmed = vi.fn();
    const report = vi.fn();
    const p = port({
      returnText,
      returnUnconfirmed,
      report,
      send: async () => ({ ok: false, reason: "No provider" })
    });
    await runStart(p, { text: "hi", staged: [] });
    expect(returnText).toHaveBeenCalledWith("new-chat", "hi");
    expect(returnUnconfirmed).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith("No provider");
  });

  it("returns an unanswered message with the note and its uploads, without a toast", async () => {
    const returnUnconfirmed = vi.fn();
    const returnFiles = vi.fn();
    const attachStaged = vi.fn(async () => ({ failure: null, ids: ["att-1"] }));
    const p = port({
      attachStaged,
      returnUnconfirmed,
      returnFiles,
      send: async () => ({ ok: false, unknown: true })
    });
    const staged = [{ id: "1", label: "a", file: new File([], "a") }];
    await runStart(p, { text: "hi", staged });
    expect(returnUnconfirmed).toHaveBeenCalledWith("new-chat", "hi", ["att-1"]);
    expect(returnFiles).toHaveBeenCalledWith("new-chat", ["att-1"]);
    expect(attachStaged).toHaveBeenCalledOnce();
    expect(p.calls).not.toContain("report");
  });

  it("returns nothing for a message that was taken", async () => {
    const p = port();
    await runStart(p, { text: "hi", staged: [], returnToDraft: true });
    expect(p.calls).toEqual(["create", "send"]);
  });

  it("rejects when no chat was made: the start screen keeps the text, or the composer gets it", async () => {
    const returnText = vi.fn();
    const createSession = async (): Promise<never> => {
      throw new Error("no chat");
    };
    const request = { text: "hi", staged: [] };
    await expect(runStart(port({ createSession, returnText }), request)).rejects.toThrow("no chat");
    expect(returnText).not.toHaveBeenCalled();
    await expect(
      runStart(port({ createSession, returnText }), { ...request, returnToDraft: true })
    ).rejects.toThrow("no chat");
    expect(returnText).toHaveBeenLastCalledWith(null, "hi");
  });

  it("keeps an upload failure in the new chat and sends nothing", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const report = vi.fn();
    const p = port({ attachStaged: async () => ({ failure: "Too large", ids: [] }), send, report });
    await runStart(p, { text: "hi", staged: [{ id: "1", label: "a", file: new File([], "a") }] });
    expect(report).toHaveBeenCalledWith("Too large");
    expect(p.calls).toContain("return");
    expect(send).not.toHaveBeenCalled();
  });
});

describe("runStart into a new worktree", () => {
  it("creates the chat with the picked branch, then sends", async () => {
    const createSession = vi.fn(async () => ({ sessionId: "new-chat", worktreeError: null }));
    const p = port({ createSession });
    await runStart(p, { text: "hi", worktree: { branchName: "fix-login" }, staged: [] });
    expect(createSession).toHaveBeenCalledWith({ branchName: "fix-login" });
    expect(p.calls).toEqual(["send"]);
  });

  it("keeps the text and sends nothing when the worktree could not be made", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const returnText = vi.fn();
    const p = port({
      createSession: async () => ({ sessionId: "new-chat", worktreeError: "branch exists" }),
      send,
      returnText
    });
    await runStart(p, { text: "hi", worktree: { branchName: "x" }, staged: [] }).catch(() => {});
    expect(send).not.toHaveBeenCalled();
    expect(returnText).toHaveBeenCalledWith("new-chat", "hi");
    // Sending again from the new chat asks for the worktree again.
    expect(worktreePickOf("new-chat")).toEqual({ branchName: "x" });
    setWorktreePick("new-chat", null);
  });
});
