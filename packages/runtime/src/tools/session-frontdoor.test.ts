import { describe, expect, it } from "vitest";

import { AgentStore } from "../agent/store/agent-store.js";
import { sessionMessaging } from "../agent/session/session-messaging-port.js";
import type {
  SessionMessageEndpoint,
  SessionMessagingHost
} from "../agent/session/session-messages.js";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { executeBuiltinTool } from "./definitions/handlers/builtin-tool-executor.js";
import type { BuiltinToolExecutorDeps } from "./definitions/handlers/builtin-tool-executor.js";
import { resolveEffectiveSessionToolName } from "./session-actions.js";
import { toolCallIsReadOnly } from "./tool-effects.js";

function endpoint(sessionId: string): SessionMessageEndpoint {
  const store = new AgentStore({ sessionId, messages: [] });
  return {
    sessionId,
    store,
    controller: {
      enqueueComposerFollowUp: () => undefined,
      noteSessionMessage: () => undefined,
      noteHarnessNotice: () => undefined,
      sendComposer: async () => undefined
    }
  };
}

function messagingHost(): SessionMessagingHost {
  const self = endpoint("sess-a");
  const other = endpoint("sess-b");
  other.store.applyUserMessage("Fix the example parser");
  const live = [self, other];
  return {
    sessionId: "sess-a",
    selfState: () => self.store.getState(),
    liveSessions: () => live.map((entry) => ({ state: entry.store.getState(), focused: false })),
    savedSessions: () => [],
    open: (id) => live.find((entry) => entry.sessionId === id) ?? null,
    peek: (id) => {
      const found = live.find((entry) => entry.sessionId === id);
      return found
        ? { messages: found.store.getState().messages, state: found.store.getState() }
        : null;
    }
  };
}

function call(name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } };
}

async function run(deps: BuiltinToolExecutorDeps, name: string, args: Record<string, unknown>) {
  return JSON.parse(await executeBuiltinTool(deps, call(name, args))) as Record<string, unknown>;
}

describe("session frontdoor", () => {
  const deps = {
    workspaceRoot: "/nonexistent",
    sessionMessaging: sessionMessaging(messagingHost())
  } as BuiltinToolExecutorDeps;

  it("routes each action to the handler of the legacy tool and returns its result", async () => {
    const frontListed = await run(deps, "session", { action: "list" });
    expect(frontListed).toEqual(await run(deps, "list_sessions", {}));
    expect(frontListed.sessions).toHaveLength(1);

    const frontRead = await run(deps, "session", { action: "read", sessionId: "sess-b" });
    expect(frontRead).toEqual(await run(deps, "read_session", { sessionId: "sess-b" }));
    expect(String(frontRead.transcript)).toContain("Fix the example parser");

    const frontSent = await run(deps, "session", {
      action: "send",
      to: "sess-b",
      message: "Please also cover tabs.",
      intent: "request"
    });
    expect(frontSent).toMatchObject({ success: true, to: "sess-b" });

    const suggested = await run(deps, "session", {
      action: "suggest",
      title: "Remove dead config option",
      summary: "The option is never read.",
      prompt: "Delete the unused option from the example config."
    });
    expect(suggested).toMatchObject({ success: true, suggested: "Remove dead config option" });
  });

  it("names the frontdoor call shape in a delegated error and rejects an unknown action", async () => {
    const missing = await run(deps, "session", { action: "read", sessionId: "chat-9999" });
    expect(missing.success).toBe(false);
    expect(JSON.stringify(missing)).not.toMatch(/list_sessions|read_session/u);

    const badSuggest = await run(deps, "session", { action: "suggest", title: "x" });
    expect(String(badSuggest.error)).toBe(
      "session action=suggest requires title and a self-contained prompt."
    );

    const unknown = await run(deps, "session", { action: "explode" });
    expect(String(unknown.error)).toContain("session requires action list|read|send|suggest");
  });

  it("refuses send in an incognito chat under the frontdoor's own name", async () => {
    const out = await run({ ...deps, incognito: true } as BuiltinToolExecutorDeps, "session", {
      action: "send",
      to: "sess-b",
      message: "hi"
    });
    expect(String(out.error)).toContain("This chat is incognito: session would keep");
  });

  it("classifies list and read as read-only, send and suggest as not", () => {
    expect(toolCallIsReadOnly("session", { action: "list" })).toBe(true);
    expect(toolCallIsReadOnly("session", { action: "read", sessionId: "s" })).toBe(true);
    expect(toolCallIsReadOnly("session", { action: "send", to: "s", message: "m" })).toBe(false);
    expect(toolCallIsReadOnly("session", { action: "suggest" })).toBe(false);
    expect(toolCallIsReadOnly("session", { action: "nope" })).toBe(false);
    expect(resolveEffectiveSessionToolName("session", '{"action":"read"}')).toBe("read_session");
    expect(resolveEffectiveSessionToolName("workspace_read", { action: "read" })).toBe(
      "workspace_read"
    );
  });
});
