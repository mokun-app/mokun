import { describe, expect, it } from "vitest";
import { AgentStore } from "../agent/store/agent-store.js";
import { acquireActionDeps } from "./action-deps.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

describe("an action on one chat keeps its chat across a focus change", () => {
  const chatA = new AgentStore({ sessionId: "chat-a" });
  const chatB = new AgentStore({ sessionId: "chat-b" });
  let focus = chatA;
  const controllers = { "chat-a": { name: "a" }, "chat-b": { name: "b" } };
  // Like the host's deps: the focused conversation behind getters.
  const deps = {
    get store() {
      return focus;
    },
    get agentController() {
      return focus === chatA ? controllers["chat-a"] : controllers["chat-b"];
    },
    sessionDeps: (id: string) =>
      id === "chat-a"
        ? { store: chatA, agentController: controllers["chat-a"] }
        : id === "chat-b"
          ? { store: chatB, agentController: controllers["chat-b"] }
          : null
  } as unknown as IpcServerDeps;

  it("binds a send or model change to the chat focused when it started", () => {
    for (const method of ["sendMessage", "setModel"]) {
      focus = chatA;
      const { deps: bound } = acquireActionDeps(deps, method);
      focus = chatB; // a switchSession lands while the action awaits
      expect(bound.store).toBe(chatA);
      expect(bound.agentController).toBe(controllers["chat-a"]);
    }
  });

  it("names the refusal for a chat that is not open here", () => {
    focus = chatA;
    expect(() => acquireActionDeps(deps, "sendMessage", "chat-gone")).toThrow(
      expect.objectContaining({ status: 404, reason: "session_not_open" })
    );
  });

  it("leaves focus-level methods on the live focus", () => {
    focus = chatA;
    const { deps: live } = acquireActionDeps(deps, "switchSession");
    focus = chatB;
    expect(live.store).toBe(chatB);
  });
});
