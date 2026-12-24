// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { useAttachmentCommands } from "./use-attachment-commands.js";

const reference = {
  kind: "browser_element" as const,
  url: "pages/home.html",
  tag: "h1",
  selector: "main > h1",
  name: "Welcome"
};

const admitted = {
  success: true,
  id: "att-1",
  filename: "h1 · Welcome",
  attachment: { id: "att-1", label: "h1 · Welcome", status: "ready", reference }
};

function setup() {
  const chatStore = { executeRaw: vi.fn() } as unknown as ChatStore;
  const hook = renderHook(() => useAttachmentCommands(chatStore, "c1", "s1"));
  return hook;
}

describe("useAttachmentCommands provisional reference", () => {
  it("shows the pick as a chip and admits it only when a send is prepared", async () => {
    const hook = setup();
    const admit = vi.fn(async () => ({ kind: "ok", id: "r", result: admitted }) as never);
    act(() =>
      hook.result.current.attachmentActions.setProvisional?.({ key: "pick-1", reference, admit })
    );
    expect(hook.result.current.attachments.drafts).toEqual([
      expect.objectContaining({ status: "provisional" })
    ]);
    expect(admit).not.toHaveBeenCalled();
    let prepared: Awaited<ReturnType<typeof hook.result.current.prepareSend>> | undefined;
    await act(async () => {
      prepared = await hook.result.current.prepareSend();
    });
    expect(admit).toHaveBeenCalledOnce();
    expect(prepared).toEqual({ ok: true, ids: ["att-1"] });
  });

  it("stops the send with the runtime's reason when the pick cannot be admitted", async () => {
    const hook = setup();
    const admit = vi.fn(
      async () => ({ kind: "ok", id: "r", result: { success: false, reason: "Gone." } }) as never
    );
    act(() =>
      hook.result.current.attachmentActions.setProvisional?.({ key: "pick-1", reference, admit })
    );
    let prepared: Awaited<ReturnType<typeof hook.result.current.prepareSend>> | undefined;
    await act(async () => {
      prepared = await hook.result.current.prepareSend();
    });
    expect(prepared).toEqual({ ok: false, reason: "Gone." });
  });
});

describe("useAttachmentCommands files of a start", () => {
  function inFront(session: { id: string }) {
    const executeRaw = vi.fn(async (method: string) => ({
      kind: "ok",
      id: method,
      result: admitted
    }));
    const chatStore = {
      executeRaw,
      getSnapshot: () => ({ focusedSessionId: session.id })
    } as unknown as ChatStore;
    const hook = renderHook(({ id }) => useAttachmentCommands(chatStore, "c1", id), {
      initialProps: { id: session.id }
    });
    const show = (id: string): void => {
      session.id = id;
      hook.rerender({ id });
    };
    return { hook, show, executeRaw };
  }

  const own = {
    success: true,
    id: "att-9",
    filename: "plan.txt",
    attachment: { id: "att-9", label: "plan.txt", status: "ready" }
  };

  it("leaves another chat's chips alone when the start's own uploads go back", () => {
    const { hook, show } = inFront({ id: "other-chat" });
    act(() => void hook.result.current.attachmentActions.adoptAdmitted?.(admitted));
    act(() => void hook.result.current.attachmentActions.adoptAdmitted?.(own));
    act(() => hook.result.current.returnFiles("new-chat", ["att-9"]));
    const ids = () => hook.result.current.attachments.drafts.map((draft) => draft.ipcId);
    expect(ids()).toEqual(["att-1"]);
    show("new-chat");
    expect(ids()).toEqual(["att-9"]);
  });

  it("uploads nothing into another chat and uploads for its own once it is in front", async () => {
    const { hook, show, executeRaw } = inFront({ id: "other-chat" });
    const staged = [{ id: "s1", label: "plan.txt", file: new File(["x"], "plan.txt") }];
    let answer: { failure: string | null; ids: string[] } | undefined;
    await act(async () => {
      answer = await hook.result.current.attachStaged(staged, "new-chat");
    });
    expect(answer?.failure).not.toBeNull();
    expect(executeRaw).not.toHaveBeenCalled();
    await act(async () => show("new-chat"));
    await waitFor(() =>
      expect(executeRaw).toHaveBeenCalledWith(
        "attach",
        expect.objectContaining({ filename: "plan.txt" }),
        { sessionId: "new-chat" }
      )
    );
  });
});
