import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import {
  getShellManager,
  killAllShellTasksForWorkspace
} from "../../tools/shell/shell-task-registry.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { editUserMessage, type EditUserMessageParams } from "./edit-user-message.js";

let root = "";
let manager: CheckpointManager;
let deps: IpcServerDeps;
let run = "";
/** What the chat and the file held each time something happened, in order. */
let events: string[] = [];

const read = () => readFileSync(path.join(root, "plan.txt"), "utf8");
const texts = () =>
  deps.store
    .getState()
    .messages.filter((message) => message.role === "user")
    .map((message) => message.text);

function edit(extra: Partial<EditUserMessageParams> = {}) {
  return editUserMessage(deps, { messageId: "m1", text: "Shorter, please", ...extra });
}

function setMessage(checkpointRunId?: string): void {
  const message = { id: "m1", role: "user", text: "Rewrite the plan", createdAt: 1, order: 0 };
  deps.store.setState((prev) => ({
    ...prev,
    messages: [{ ...message, ...(checkpointRunId ? { checkpointRunId } : {}) } as StoreMessage]
  }));
}

beforeEach(() => {
  root = makeTempDirSync("mokun-edit-restore-");
  manager = new CheckpointManager(root, "chat-1");
  events = [];
  deps = {
    workspaceRoot: root,
    checkpointManager: manager,
    store: new AgentStore(),
    agentController: {
      truncateConversationHistory: () => events.push(`truncate:${read()}`),
      sendComposer: async (text: string) => void events.push(`send:${text}`)
    },
    persistSession: () => events.push("persist")
  } as unknown as IpcServerDeps;
  writeFileSync(path.join(root, "plan.txt"), "original");
  run = manager.beginRun("agent");
  manager.recordBeforeWrite("plan.txt");
  writeFileSync(path.join(root, "plan.txt"), "by agent");
  manager.recordAfterWrite("plan.txt");
  setMessage(run);
});

describe("editing a message and restoring its files", () => {
  it("restores, then truncates, then sends", async () => {
    await expect(edit({ restoreFiles: true })).resolves.toEqual({ success: true });

    expect(events).toEqual(["truncate:original", "persist", "send:Shorter, please"]);
    expect(deps.store.getState().messages.map((message) => message.role)).toEqual(["system"]);
  });

  it("names what the undone part left running", async () => {
    const { sessionId } = deps.store.getState();
    getShellManager(root).start("sleep 64", 0, {
      escalate: true,
      owner: { orchestrator: {}, submit: {}, sessionId }
    });

    await edit({ restoreFiles: true });
    killAllShellTasksForWorkspace(root);

    const notices = deps.store.getState().messages.map((message) => message.text);
    expect(notices).toEqual([
      expect.stringContaining("Checkpoint restored"),
      expect.stringContaining(": sleep 64. ")
    ]);
  });

  it("leaves the files alone without the flag", async () => {
    await expect(edit()).resolves.toEqual({ success: true });

    expect(read()).toBe("by agent");
    expect(events).toEqual(["truncate:by agent", "send:Shorter, please"]);
    expect(deps.store.getState().messages).toEqual([]);
  });

  it.each<[string, () => void, Partial<EditUserMessageParams>]>([
    ["the new text is empty", () => undefined, { text: " " }],
    ["another process runs the chat", () => (deps.claimForRun = () => false), {}],
    [
      "an attachment is unknown",
      () => {
        deps.attachments = { resolve: async () => ({ missing: ["gone"] }) } as never;
      },
      { attachments: ["gone"] }
    ]
  ])("restores nothing when %s", async (_name, arrange, extra) => {
    arrange();

    await expect(edit({ restoreFiles: true, ...extra })).resolves.toMatchObject({
      success: false
    });

    expect(read()).toBe("by agent");
    expect(texts()).toEqual(["Rewrite the plan"]);
    expect(events).toEqual([]);
  });

  it("names what something else changed, and keeps it when told to", async () => {
    writeFileSync(path.join(root, "plan.txt"), "typed in another editor");

    await expect(edit({ restoreFiles: true })).resolves.toMatchObject({
      success: false,
      changedFiles: ["plan.txt"]
    });
    expect(texts()).toEqual(["Rewrite the plan"]);
    expect(events).toEqual([]);

    await expect(edit({ restoreFiles: true, onChanged: "keep" })).resolves.toEqual({
      success: true
    });
    expect(read()).toBe("typed in another editor");
  });

  it("refuses a message without a checkpoint", async () => {
    setMessage();

    await expect(edit({ restoreFiles: true })).resolves.toMatchObject({
      success: false,
      reason: expect.stringContaining("no checkpoint")
    });
    expect(read()).toBe("by agent");
    expect(events).toEqual([]);
  });
});
