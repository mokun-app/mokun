// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { assertNamedControls } from "../../test/a11y-assertions.js";
import {
  composerQueueItem,
  emptySessionSnapshot,
  liveTurnSnapshot
} from "../../test/fixtures/agent-state.js";
import { createLiveChat, LiveChatView } from "../../test/render-harness.js";

function emit(
  harness: ReturnType<typeof createLiveChat>,
  kind: "state" | "statePatch",
  data: unknown
): void {
  act(() => {
    harness.transport.emit(kind, data);
  });
}

async function connectedSession(sessionId = "s-live"): Promise<ReturnType<typeof createLiveChat>> {
  const harness = createLiveChat();
  render(<LiveChatView harness={harness} mode="light" />);
  await harness.store.connect("/tmp/ws", "code");
  emit(harness, "state", { ...emptySessionSnapshot(sessionId) });
  return harness;
}

describe("ChatLive", () => {
  it("runs send → stream → finished-turn loop through the real store path", async () => {
    const harness = await connectedSession();
    expect(screen.getByRole("button", { name: "Fix a bug" })).toBeDefined();

    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Where is auth?" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    await waitFor(() => expect(harness.transport.methodsCalled("sendMessage")).toHaveLength(1));
    expect(harness.transport.methodsCalled("sendMessage")[0]?.params).toEqual({
      text: "Where is auth?",
      clientMessageId: expect.any(String)
    });

    // Generation starts: cancel affordance, then live rail + streaming text.
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      generating: true,
      streamingText: "Checking…"
    });
    expect(screen.getByLabelText("Stop")).toBeDefined();
    emit(harness, "statePatch", {
      liveTurnPresentation: liveTurnSnapshot(),
      streamingText: "Checking…"
    });
    // The finished thought and the running tool share one beat of the live rail.
    expect(screen.queryByLabelText("Current activity")).toBeNull();
    expect(screen.getByLabelText("Working").textContent).toContain("Searching auth");

    // Finish: collapsed rail behind the server summary, transcript intact.
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      generating: false,
      messages: [
        { id: "u1", order: 1, createdAt: 1, role: "user", text: "Where is auth?" },
        {
          id: "a1",
          order: 2,
          createdAt: 2,
          role: "assistant",
          text: "In src/auth.ts.",
          turnPresentation: withGroups({
            turnId: "turn-1",
            startedAt: 2,
            collapseSummary: "Searched workspace",
            steps: [
              {
                id: "s1",
                kind: "tool",
                phase: "completed",
                title: "Search auth",
                summary: "Search auth",
                icon: "search"
              }
            ]
          })
        }
      ]
    });
    expect(screen.queryByLabelText("Working")).toBeNull();
    expect(screen.getByText("In src/auth.ts.")).toBeDefined();
    // One search is a plain row, not an explore group.
    expect(screen.getByText("Search auth")).toBeDefined();
    assertNamedControls(document, "live-loop");
  });

  it("cancels generation through the composer", async () => {
    const harness = await connectedSession();
    emit(harness, "state", { ...emptySessionSnapshot("s-live"), generating: true });
    fireEvent.click(screen.getByLabelText("Stop"));
    await waitFor(() => expect(harness.transport.methodsCalled("cancel")).toHaveLength(1));
  });

  it("lists queued follow-ups and removes one by id", async () => {
    const harness = await connectedSession();
    harness.transport.respondOk("sendMessage", () => ({ success: true, queued: true }));
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "later" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    await waitFor(() => expect(harness.transport.methodsCalled("sendMessage")).toHaveLength(1));
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      generating: true,
      composerQueue: [composerQueueItem("q1", "later"), composerQueueItem("q2", "even later")]
    });
    fireEvent.click(screen.getByRole("button", { name: "Show all queued messages" }));
    const rows = screen.getAllByLabelText("Queued follow-up");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining("later"),
      expect.stringContaining("even later")
    ]);
    fireEvent.click(screen.getAllByLabelText("Remove queued follow-up")[0]!);
    await waitFor(() =>
      expect(harness.transport.methodsCalled("clearComposerQueue")).toHaveLength(1)
    );
    const clear = harness.transport.methodsCalled("clearComposerQueue")[0];
    expect(clear?.params).toEqual({ id: "q1" });
    expect(clear?.sessionId).toBe("s-live");
  });

  it("steers a queued follow-up into the running agent", async () => {
    const harness = await connectedSession();
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      generating: true,
      composerQueue: [composerQueueItem("q1", "use tabs instead")]
    });
    fireEvent.click(screen.getByLabelText("Send queued follow-up now"));
    await waitFor(() =>
      expect(harness.transport.methodsCalled("steerComposerQueue")).toHaveLength(1)
    );
    const steer = harness.transport.methodsCalled("steerComposerQueue")[0];
    expect(steer?.params).toEqual({ id: "q1" });
    expect(steer?.sessionId).toBe("s-live");
    // The runtime marks it steered, then it leaves the queue as a user message.
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      generating: true,
      composerQueue: [composerQueueItem("q1", "use tabs instead", { steer: true })]
    });
    expect(screen.getByLabelText("Follow-up waiting for the current step")).toBeDefined();
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      generating: true,
      messages: [{ id: "u2", order: 1, createdAt: 1, role: "user", text: "use tabs instead" }]
    });
    expect(screen.queryByLabelText("Queued follow-ups")).toBeNull();
  });

  it("switches the approval mode and answers the plan card for the displayed chat", async () => {
    const harness = await connectedSession();
    expect(screen.getByLabelText("Approval mode").textContent).toContain("Accept edits");
    fireEvent.click(screen.getByLabelText("Approval mode"));
    fireEvent.click(screen.getAllByRole("menuitemradio")[3]!);
    await waitFor(() => expect(harness.transport.methodsCalled("setApprovalMode")).toHaveLength(1));
    const set = harness.transport.methodsCalled("setApprovalMode")[0];
    expect(set?.params).toEqual({ mode: "plan" });
    expect(set?.sessionId).toBe("s-live");

    // The runtime broadcasts the mode; a plan reply arrives marked, run idle.
    const planned = [
      { id: "u1", order: 1, createdAt: 1, role: "user", text: "Refactor auth" },
      {
        id: "a1",
        order: 2,
        createdAt: 2,
        role: "assistant",
        text: "Plan: extract the check.",
        planApproval: true
      }
    ];
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      approvalMode: "plan",
      generating: true,
      messages: planned.slice(0, 1)
    });
    expect(screen.getByLabelText("Approval mode").textContent).toContain("Plan");
    expect(screen.queryByTestId("plan-approve")).toBeNull();
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      approvalMode: "plan",
      messages: planned
    });

    // A stale mark outside plan mode shows no card.
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      approvalMode: "accept-edits",
      messages: planned
    });
    expect(screen.queryByTestId("plan-approve")).toBeNull();
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      approvalMode: "plan",
      messages: planned
    });

    fireEvent.click(screen.getByTestId("plan-approve"));
    await waitFor(() =>
      expect(harness.transport.methodsCalled("resolvePlanApproval")).toHaveLength(1)
    );
    const call = harness.transport.methodsCalled("resolvePlanApproval")[0];
    expect(call?.params).toEqual({ messageId: "a1", decision: "approve" });
    expect(call?.sessionId).toBe("s-live");
    // The runtime owns the mode switch and proceed turn; the client composes neither.
    expect(harness.transport.methodsCalled("setApprovalMode")).toHaveLength(1);
    expect(harness.transport.methodsCalled("sendMessage")).toHaveLength(0);
  });

  it("keeps the transcript under a reconnect notice on malformed frames", async () => {
    const harness = await connectedSession();
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Hi" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter", shiftKey: false });
    await waitFor(() => expect(harness.transport.methodsCalled("sendMessage")).toHaveLength(1));
    emit(harness, "state", {
      ...emptySessionSnapshot("s-live"),
      messages: [{ id: "u1", order: 1, createdAt: 1, role: "user", text: "Hi" }]
    });
    // The next sequential frame carries a malformed delta, so the gap rule
    // does not mask the malformed-delta path.
    emit(harness, "statePatch", { messagesDelta: { upsert: [{ noId: true }] } });
    expect(screen.getByText(/Reconnecting/)).toBeDefined();
    expect(screen.getByText("Hi")).toBeDefined();
  });
});
