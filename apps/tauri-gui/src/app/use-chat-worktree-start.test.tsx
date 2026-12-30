// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { INITIAL_CHAT_STORE_VIEW } from "../application/chat-store-view.js";
import type { StartWorktreeOutcome } from "../domain/session-worktree.js";
import type { AppCommands } from "./use-app-commands.js";
import { useChatWorktreeStart } from "./use-chat-worktree-start.js";

afterEach(cleanup);

const view = {
  ...INITIAL_CHAT_STORE_VIEW,
  focusedSessionId: "s",
  stream: {
    ...INITIAL_CHAT_STORE_VIEW.stream,
    sessionId: "s",
    scalars: { gitStrip: { root: "/work/demo", repoName: "demo", branch: "main" } }
  }
};

function pickWorktree(answer: StartWorktreeOutcome) {
  const startSessionWorktree = vi.fn(async () => answer);
  const commands = {
    ready: true,
    sessions: { sessions: [] },
    startSessionWorktree
  } as unknown as AppCommands;
  const chatStore = { getSnapshot: () => view } as unknown as ChatStore;
  const hook = renderHook(() =>
    useChatWorktreeStart({ theme: "light", surface: "code", view, chatStore, commands })
  );
  const picker = render(<>{hook.result.current.slot}</>);
  fireEvent.click(screen.getByRole("button", { name: /Where this chat works/ }));
  fireEvent.click(screen.getByText("New worktree"));
  picker.unmount();
  return { hook, startSessionWorktree };
}

describe("useChatWorktreeStart", () => {
  it("makes the worktree before the message goes out", async () => {
    const { hook, startSessionWorktree } = pickWorktree({ ok: true });
    const send = vi.fn(async () => ({ ok: true, queued: false }));
    await act(async () => void (await hook.result.current.send(send)));
    expect(startSessionWorktree).toHaveBeenCalledWith("s", "");
    expect(send).toHaveBeenCalledOnce();
  });

  it("sends nothing and keeps the draft when the worktree cannot be made", async () => {
    const { hook } = pickWorktree({ ok: false, reason: "branch exists" });
    const send = vi.fn(async () => ({ ok: true, queued: false }));
    let result: unknown;
    await act(async () => void (result = await hook.result.current.send(send)));
    expect(result).toEqual({ ok: false, queued: false, reason: "branch exists" });
    expect(send).not.toHaveBeenCalled();
  });
});
