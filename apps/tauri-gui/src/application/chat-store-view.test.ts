import { describe, expect, it } from "vitest";
import type { RuntimeStreamEvent } from "@mokun/runtime/ipc/browser";
import { INITIAL_CHAT_STORE_VIEW, projectStreamEvent } from "./chat-store-view.js";
import { INITIAL_CHAT_STREAM_STATE } from "./chat-stream-reducer.js";

function stateEvent(data: Record<string, unknown>): RuntimeStreamEvent {
  return { connectionId: "c1", deliveryIndex: 0, kind: "state", data } as RuntimeStreamEvent;
}

describe("projectStreamEvent", () => {
  it("keeps the view reference when nothing changed", () => {
    const view = INITIAL_CHAT_STORE_VIEW;
    const event = { ...stateEvent({}), kind: "statePatch" } as RuntimeStreamEvent;
    const projected = projectStreamEvent(view, event, view.stream);
    expect(projected.view).toBe(view);
    expect(projected.focusedSessionChanged).toBe(false);
    expect(projected.connectionChanged).toBe(false);
  });

  it("adopts focus, incognito and a new connection from a snapshot", () => {
    const view = INITIAL_CHAT_STORE_VIEW;
    const nextStream = { ...INITIAL_CHAT_STREAM_STATE, connectionId: "c1" };
    const projected = projectStreamEvent(
      view,
      stateEvent({ sessionId: "s1", incognito: true }),
      nextStream
    );
    expect(projected.view.focusedSessionId).toBe("s1");
    expect(projected.view.incognito).toBe(true);
    expect(projected.view.detailsVersion).toBe(view.detailsVersion + 1);
    expect(projected.focusedSessionChanged).toBe(true);
    expect(projected.connectionChanged).toBe(true);
  });

  it("a statePatch moves the thinking level in the models view", () => {
    const view = INITIAL_CHAT_STORE_VIEW;
    const event = { ...stateEvent({}), kind: "statePatch" } as RuntimeStreamEvent;
    const scalars = { ...view.stream.scalars, chatThinkingEffective: "high" };
    const projected = projectStreamEvent(view, event, { ...view.stream, scalars });
    expect(projected.view.models.chatThinkingEffective).toBe("high");
    const cleared = projectStreamEvent(projected.view, event, {
      ...projected.view.stream,
      scalars: {}
    });
    expect(cleared.view.models.chatThinkingEffective).toBeNull();
  });
});
