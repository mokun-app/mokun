import { describe, expect, it, vi } from "vitest";
import { runStart, type StartChatPort } from "./start-chat.js";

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
    createSession: note("create", "new-chat"),
    selectModel: note("model", undefined),
    setThinkingMode: note("thinking", undefined),
    attachStaged: note("attach", null),
    send: note("send", { ok: true }),
    returnText: () => void calls.push("return"),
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
    await expect(runStart(port({ selectModel: refused, send }), request)).rejects.toThrow(
      "refused"
    );
    expect(send).not.toHaveBeenCalled();
  });

  it("hands text and files to the new chat when a start nobody can retry is refused", async () => {
    const returnText = vi.fn();
    const attachStaged = vi.fn(async () => null);
    const send = vi.fn(async () => ({ ok: true }));
    const selectModel = async (): Promise<never> => {
      throw new Error("refused");
    };
    const staged = [{ id: "1", label: "a.txt", file: new File(["a"], "a.txt") }];
    const request = { text: "hi", choice: { model: { id: "m" } }, staged };
    const p = port({ selectModel, returnText, attachStaged, send });
    await expect(runStart(p, { ...request, returnToDraft: true })).rejects.toThrow("refused");
    expect(returnText).toHaveBeenCalledWith("new-chat", "hi");
    expect(attachStaged).toHaveBeenCalledWith(staged);
    expect(send).not.toHaveBeenCalled();
  });

  it("uploads once when the send itself is refused, and names no chat when none was made", async () => {
    const returnText = vi.fn();
    const attachStaged = vi.fn(async () => null);
    const staged = [{ id: "1", label: "a", file: new File([], "a") }];
    const request = { text: "hi", staged, returnToDraft: true };
    const unsent = port({ returnText, attachStaged, send: async () => ({ ok: false }) });
    await expect(runStart(unsent, request)).rejects.toThrow();
    expect(attachStaged).toHaveBeenCalledOnce();
    const createSession = async (): Promise<never> => {
      throw new Error("no chat");
    };
    await expect(runStart(port({ createSession, returnText }), request)).rejects.toThrow("no chat");
    expect(returnText).toHaveBeenLastCalledWith(null, "hi");
  });

  it("leaves the text with a start screen that is still open", async () => {
    const p = port({ send: async () => ({ ok: false }) });
    await expect(runStart(p, { text: "hi", staged: [] })).rejects.toThrow();
    expect(p.calls).not.toContain("return");
  });

  it("rejects with the upload failure and sends nothing", async () => {
    const send = vi.fn(async () => ({ ok: true }));
    const p = port({ attachStaged: async () => "Too large", send });
    await expect(
      runStart(p, { text: "hi", staged: [{ id: "1", label: "a", file: new File([], "a") }] })
    ).rejects.toThrow("Too large");
    expect(send).not.toHaveBeenCalled();
  });
});
