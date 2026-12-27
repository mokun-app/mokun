import { describe, expect, it } from "vitest";
import { ChatStore, selectMessages } from "./chat-store.js";
import { connectionNotice } from "./derived/connection-notice.js";
import { FakeTransport } from "../test/fake-runtime.js";
import { emptySessionSnapshot } from "../test/fixtures/agent-state.js";

/** One chat of folder A on screen, over a transport that can refuse the next connect. */
async function chatOfA() {
  const transport = new FakeTransport();
  const store = new ChatStore(transport);
  await store.connect("/work/a", "code");
  transport.emit("state", {
    ...emptySessionSnapshot("s1"),
    messages: [{ id: "u1", order: 1, createdAt: 0, role: "user", text: "Hello from A" }]
  });
  const refuse = (): void => {
    transport.connect = async () => {
      throw new Error("sandbox_floor: another client runs it without the sandbox");
    };
  };
  return { store, transport, refuse };
}

describe("a folder that cannot be connected", () => {
  it("does not keep another folder's chat beside its error", async () => {
    const { store, refuse } = await chatOfA();
    await store.disconnect();
    refuse();
    await expect(store.connect("/work/b", "code")).rejects.toThrow();
    expect(store.getSnapshot().connection).toBe("failed");
    expect(selectMessages(store.getSnapshot())).toEqual([]);
  });

  it("keeps the chat when the same folder cannot be reached again", async () => {
    const { store, refuse } = await chatOfA();
    await store.disconnect();
    refuse();
    await expect(store.connect("/work/a", "code")).rejects.toThrow();
    expect(selectMessages(store.getSnapshot())).toHaveLength(1);
  });
});

describe("a runtime put to sleep", () => {
  it("is asleep, not stopped by a failure, until the next connect", async () => {
    const { store } = await chatOfA();
    await store.sleep();
    const view = store.getSnapshot();
    expect(view.asleep).toBe(true);
    expect(connectionNotice(view.connection, 0, 1, undefined, null, view.asleep)).toMatchObject({
      kind: "asleep",
      title: "Asleep",
      role: "status"
    });
    expect(selectMessages(view)).toHaveLength(1);
    await store.connect("/work/a", "code");
    expect(store.getSnapshot().asleep).toBe(false);
  });
});
