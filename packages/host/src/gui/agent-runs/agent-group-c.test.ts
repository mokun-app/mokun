import { AgentStore } from "@mokun/runtime";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { openBackgroundSession } from "../ipc-session-deps.js";
import { saveSessionScope } from "../session-persist.js";
import { createAgentsHost } from "@mokun/runtime";
import { harness, saveAgent, type Harness } from "./agent-runs-test-harness.js";

vi.mock("@mokun/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@mokun/runtime")>()),
  setSessionOrigin: vi.fn(() => true),
  renameSession: vi.fn(() => true),
  checkModelReachable: vi.fn(async () => ({ ok: true }))
}));
vi.mock("../ipc-session-deps.js", () => ({ openBackgroundSession: vi.fn() }));
vi.mock("../session-persist.js", () => ({ saveSessionScope: vi.fn() }));

beforeEach(() => {
  vi.mocked(openBackgroundSession).mockReset();
  vi.mocked(saveSessionScope).mockReset();
});

function addChat(h: Harness, id: string): AgentStore {
  const store = new AgentStore({ sessionId: id });
  h.scopes.set(id, { store, sendComposer: vi.fn(), enqueued: [] });
  return store;
}

describe("runAgent attachments", () => {
  it("hands admitted attachments to the first message and refuses unknown ids", async () => {
    const h = await harness();
    saveAgent(h, "project");
    h.attachmentKinds.set("a1", "document");
    h.attachmentKinds.set("a2", "image");
    const host = createAgentsHost(h.ctx);

    const refused = await host.runAgent({
      name: "morning",
      projectId: "proj-a",
      attachments: ["a1", "ghost"]
    });
    expect(refused).toMatchObject({
      success: false,
      error: "An attached file is no longer available. Attach it again."
    });
    expect(h.created).toHaveLength(0);

    const started = await host.runAgent({
      name: "morning",
      projectId: "proj-a",
      extraText: "look at these",
      attachments: ["a1", "a2"]
    });
    expect(started.success).toBe(true);
    const sent = h.scopes.get("run-1")!.sendComposer;
    await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(sent).toHaveBeenCalledWith(expect.stringContaining("look at these"), {
      imageAttachments: [{ id: "a2" }],
      documentAttachments: [{ id: "a1" }]
    });
    await vi.waitFor(() => expect(h.attachmentCalls.releaseRun).toEqual([["a1", "a2"]]));
    expect(h.attachmentCalls.markSent).toEqual([["a1", "a2"]]);
  });

  it("refuses attachments for a script agent", async () => {
    const h = await harness();
    saveAgent(h, "project", { mode: "script", script: "make", grants: ["Bash(make)"] });
    h.attachmentKinds.set("a1", "document");
    const out = await createAgentsHost(h.ctx).runAgent({
      name: "morning",
      projectId: "proj-a",
      attachments: ["a1"]
    });
    expect(out).toMatchObject({
      success: false,
      error: "A script automation takes no attachments."
    });
  });
});

describe("the started notice", () => {
  it("lands in the chat the run was started from, saved with it, and not in the run chat", async () => {
    const h = await harness();
    saveAgent(h, "project");
    const current = addChat(h, "chat-1");
    const out = await createAgentsHost(h.ctx).runAgent({
      name: "morning",
      projectId: "proj-a",
      fromSessionId: "chat-1"
    });
    expect(out).toEqual({ success: true, sessionId: "run-1" });
    const rows = current.getState().messages;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      role: "system",
      noticeKind: "agent_started",
      noticeArgs: { title: "Morning overview", sessionId: "run-1" }
    });
    expect(saveSessionScope).toHaveBeenCalledWith(
      h.ctx,
      expect.objectContaining({ sessionId: "chat-1" })
    );
    expect(
      h.scopes
        .get("run-1")!
        .store.getState()
        .messages.some((m) => m.noticeKind)
    ).toBe(false);
  });

  it("writes nothing for a start without a source chat or a failed start", async () => {
    const h = await harness();
    saveAgent(h, "project");
    const current = addChat(h, "chat-1");
    await createAgentsHost(h.ctx).runAgent({ name: "morning", projectId: "proj-a" });
    await expect(
      createAgentsHost(h.ctx).runAgent({ name: "ghost", fromSessionId: "chat-1" })
    ).rejects.toThrow(/No automation/);
    expect(current.getState().messages).toEqual([]);
  });
});

describe("getChatAgentSeed", () => {
  it("reads the true first message and tools from the whole live transcript", async () => {
    const h = await harness();
    const store = addChat(h, "chat-1");
    store.applyUserMessage("Every Monday summarize the repo");
    store.applyAssistantMessage?.("ok");
    for (let i = 0; i < 40; i += 1) store.applyUserMessage(`follow up ${i}`);
    const host = createAgentsHost(h.ctx);
    const seed = await host.getChatAgentSeed({ sessionId: "chat-1" });
    expect(seed).toMatchObject({
      success: true,
      firstUserMessage: "Every Monday summarize the repo"
    });
    expect(await host.getChatAgentSeed({ sessionId: "nope" })).toMatchObject({ success: false });
  });
});
