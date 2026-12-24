// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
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

describe("useAttachmentCommands uploads of a failed start", () => {
  it("wait for their chat while another one is in front, without being released", () => {
    const chatStore = { executeRaw: vi.fn() } as unknown as ChatStore;
    const hook = renderHook(({ session }) => useAttachmentCommands(chatStore, "c1", session), {
      initialProps: { session: "elsewhere" }
    });
    act(() => void hook.result.current.attachmentActions.adoptAdmitted?.(admitted));
    act(() => hook.result.current.returnFiles("new-chat", ["att-1"]));
    expect(hook.result.current.attachments.drafts).toEqual([]);
    hook.rerender({ session: "new-chat" });
    expect(hook.result.current.uploadedIds()).toEqual(["att-1"]);
    expect(chatStore.executeRaw).not.toHaveBeenCalled();
  });
});
