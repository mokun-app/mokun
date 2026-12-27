// @vitest-environment jsdom
import { activityFixture } from "../test/fixtures/session-activity.js";
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  INITIAL_CHAT_STORE_VIEW,
  type ChatStoreView,
  type SessionActivityView
} from "../application/chat-store-view.js";
import type { PendingPermissionView } from "../application/interaction-store.js";
import type { AttentionNotification } from "../domain/attention-notifications.js";
import type { AgentRunEndView } from "../domain/agents.js";
import { pendingPermissionFixture } from "../test/fixtures/permission-view.js";
import { useAttentionNotifications, type AgentRunEnds } from "./use-attention-notifications.js";

vi.mock("../infrastructure/tauri/notification-bridge.js", () => ({
  deliverSystemNotification: vi.fn(async () => {})
}));

const permission: PendingPermissionView = pendingPermissionFixture({
  toolCallId: "call-1",
  toolName: "shell_task"
});

const activityRow = activityFixture;

/** The focused chat `s1`'s activity row follows `generating`; `extra` adds live chats. */
function viewWith(
  overrides: Partial<ChatStoreView>,
  generating = false,
  extra: Record<string, SessionActivityView> = {}
): ChatStoreView {
  return {
    ...INITIAL_CHAT_STORE_VIEW,
    focusedSessionId: "s1",
    sessionActivity: { s1: activityRow({ generating }), ...extra },
    ...overrides
  };
}

function setup(active: boolean, available = true) {
  const deliver = vi.fn(async (_notification: AttentionNotification) => {});
  const deps = { deliver, isAppActive: () => active };
  const catalog = [
    { id: "s1", title: "Focused" },
    { id: "bg", title: "Background work" }
  ];
  const hook = renderHook(
    ({ view }: { view: ChatStoreView }) =>
      useAttentionNotifications(view, { available }, catalog, deps),
    { initialProps: { view: viewWith({}) } }
  );
  return { deliver, hook };
}

describe("useAttentionNotifications", () => {
  it("notifies a new permission prompt while the window is unfocused", () => {
    const { deliver, hook } = setup(false);
    hook.rerender({ view: viewWith({ pendingPermission: permission }) });
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Mokun needs you", body: permission.presentation.title })
    );
    hook.rerender({ view: viewWith({ pendingPermission: permission }) });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("stays quiet while focused and when the capability is unavailable", () => {
    const focused = setup(true);
    focused.hook.rerender({ view: viewWith({ pendingPermission: permission }) });
    expect(focused.deliver).not.toHaveBeenCalled();

    const gated = setup(false, false);
    gated.hook.rerender({ view: viewWith({ pendingPermission: permission }, true) });
    gated.hook.rerender({ view: viewWith({ pendingPermission: permission }, false) });
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(gated.deliver).not.toHaveBeenCalled();
  });

  it("posts Response ready on the generating → idle edge and re-posts on blur", () => {
    const { deliver, hook } = setup(false);
    hook.rerender({ view: viewWith({}, true) });
    hook.rerender({ view: viewWith({}, false) });
    expect(deliver).toHaveBeenLastCalledWith(
      expect.objectContaining({ title: "Focused", body: "Response ready." })
    );

    hook.rerender({ view: viewWith({ pendingPermission: permission }) });
    deliver.mockClear();
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ body: permission.presentation.title })
    );
  });

  it("raises attention for a background chat whose activity flips to an ask", () => {
    const { deliver, hook } = setup(false);
    hook.rerender({ view: viewWith({}, false, { bg: activityRow({ generating: true }) }) });
    expect(deliver).not.toHaveBeenCalled();
    hook.rerender({
      view: viewWith({}, false, { bg: activityRow({ generating: true, pendingPermission: true }) })
    });
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "mokun.hitl.permission.chat.bg",
        body: "Background work needs approval",
        sessionId: "bg"
      })
    );
    hook.rerender({
      view: viewWith({}, false, {
        bg: activityRow({ generating: true, pendingPermission: true }),
        other: activityRow({ pendingUserInput: true })
      })
    });
    expect(deliver).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: "mokun.hitl.input.chat.other",
        sessionId: "other"
      })
    );
    expect(deliver).toHaveBeenCalledTimes(2);

    // Background asks posted already; blur re-posts only the focused chat's prompt.
    deliver.mockClear();
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
    expect(deliver).not.toHaveBeenCalled();
  });

  it("posts a background chat's events while the window is focused, not the focused chat's", () => {
    const { deliver, hook } = setup(true);
    hook.rerender({ view: viewWith({}, true, { bg: activityRow({ generating: true }) }) });
    hook.rerender({
      view: viewWith({}, false, { bg: activityRow({ outcome: "blocked" }) })
    });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Background work", event: "run_failed", sessionId: "bg" })
    );
  });

  it("follows the notification level", () => {
    const deliver = vi.fn(async (_notification: AttentionNotification) => {});
    const deps = { deliver, isAppActive: () => false, level: () => "important" as const };
    const hook = renderHook(
      ({ view }: { view: ChatStoreView }) =>
        useAttentionNotifications(view, { available: true }, [], deps),
      { initialProps: { view: viewWith({}, true) } }
    );
    hook.rerender({ view: viewWith({}, false) });
    expect(deliver).not.toHaveBeenCalled();
    hook.rerender({ view: viewWith({ pendingPermission: permission }) });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("posts a background chat's completion when it finishes and is released", () => {
    const { deliver, hook } = setup(false);
    hook.rerender({ view: viewWith({}, false, { bg: activityRow({ generating: true }) }) });
    hook.rerender({ view: viewWith({}, false) });
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Background work",
        body: "Response ready.",
        sessionId: "bg"
      })
    );
  });

  it("does not post Response ready when focus moves away from a running chat", () => {
    const { deliver, hook } = setup(false);
    hook.rerender({ view: viewWith({}, true, { s2: activityRow() }) });
    // Focus moves to s2; s1 keeps running in the background.
    hook.rerender({
      view: viewWith({ focusedSessionId: "s2" }, true, { s2: activityRow() })
    });
    expect(deliver).not.toHaveBeenCalled();
  });
});

describe("settled unattended agent runs", () => {
  const end = (sessionId: string, endedAt: number, over: Partial<AgentRunEndView> = {}) => ({
    sessionId,
    agent: "digest",
    title: "Morning digest",
    projectId: "p1",
    status: "completed" as const,
    endedAt,
    notifies: true,
    ...over
  });
  const frontOf = (ends: AgentRunEndView[], source = "chat-space"): AgentRunEnds => ({
    foreground: { source, ends },
    background: null
  });

  function runs(active = false) {
    const deliver = vi.fn(async (_notification: AttentionNotification) => {});
    const catalog = [
      { id: "s1", title: "Focused" },
      { id: "sched", title: "Scheduled chat" },
      { id: "mine", title: "Run now chat" }
    ];
    const hook = renderHook(
      ({ view, agentRuns }: { view: ChatStoreView; agentRuns?: AgentRunEnds | undefined }) =>
        useAttentionNotifications(
          view,
          { available: true },
          catalog,
          {
            deliver,
            isAppActive: () => active
          },
          agentRuns
        ),
      { initialProps: { view: viewWith({}) } as { view: ChatStoreView; agentRuns?: AgentRunEnds } }
    );
    return { deliver, hook };
  }

  it("takes the first status as the baseline and then posts a new run once, by the runtime's verdict", () => {
    const { deliver, hook } = runs();
    hook.rerender({ view: viewWith({}), agentRuns: frontOf([end("old", 1)]) });
    expect(deliver).not.toHaveBeenCalled();
    hook.rerender({ view: viewWith({}), agentRuns: frontOf([end("new", 5), end("old", 1)]) });
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Morning digest",
        body: "Response ready.",
        sessionId: "new"
      })
    );
    hook.rerender({ view: viewWith({}), agentRuns: frontOf([end("new", 5), end("old", 1)]) });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it("does not post a quiet run, and honours the global level", () => {
    const { deliver, hook } = runs();
    hook.rerender({ view: viewWith({}), agentRuns: frontOf([]) });
    hook.rerender({ view: viewWith({}), agentRuns: frontOf([end("q", 3, { notifies: false })]) });
    expect(deliver).not.toHaveBeenCalled();
  });

  it("posts a blocked run the runtime reports, with no chat to open", () => {
    const { deliver, hook } = runs();
    hook.rerender({ view: viewWith({}), agentRuns: frontOf([]) });
    hook.rerender({
      view: viewWith({}),
      agentRuns: frontOf([end("blocked:digest:1", 4, { status: "blocked" })])
    });
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Morning digest", sessionId: null, event: "run_failed" })
    );
  });

  it("posts a run of the background chat runtime while a code project is in front", () => {
    const { deliver, hook } = runs();
    hook.rerender({
      view: viewWith({}),
      agentRuns: { foreground: { source: "/work/a", ends: [] }, background: [] }
    });
    hook.rerender({
      view: viewWith({}),
      agentRuns: { foreground: { source: "/work/a", ends: [] }, background: [end("bg1", 9)] }
    });
    expect(deliver).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "bg1" }));
  });

  it("does not post the same unattended run again from the chat's own end", () => {
    const { deliver, hook } = runs();
    hook.rerender({
      view: viewWith({}, false, { sched: activityRow({ generating: true }) }),
      agentRuns: frontOf([])
    });
    hook.rerender({
      view: viewWith({}),
      agentRuns: frontOf([end("sched", 7, { notifies: false })])
    });
    // The chat's generating → done edge is the same run: the runtime already said it stays quiet.
    expect(deliver).not.toHaveBeenCalled();
  });

  it("still posts a run the person started, which recentEnds does not list", () => {
    const { deliver, hook } = runs();
    hook.rerender({ view: viewWith({}, false, { mine: activityRow({ generating: true }) }) });
    hook.rerender({ view: viewWith({}) });
    expect(deliver).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "mine" }));
  });
});
