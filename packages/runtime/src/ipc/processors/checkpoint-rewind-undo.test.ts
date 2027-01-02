import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { messageActionsById } from "../../agent/presentation/message-actions.js";
import { AgentStore } from "../../agent/store/agent-store.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { rewindTo } from "./checkpoint-rewind-actions.js";
import { rewindUndoRow, undoRewind } from "./checkpoint-rewind-undo.js";
import { handleGenerationAction } from "./generation-processor.js";

vi.mock("../../tools/browser-pane/browser-pane-dev-origins.js", async (original) => ({
  ...(await original<typeof import("../../tools/browser-pane/browser-pane-dev-origins.js")>()),
  devServerOriginsOfSession: () => ["http://loopback:8099"]
}));

let file = "";
let store: AgentStore;
let deps: IpcServerDeps;
let run = "";
const restoreHistory = vi.fn();

const texts = () =>
  store
    .getState()
    .messages.filter((message) => message.role !== "system")
    .map((message) => message.text);

const say = (id: string, role: "user" | "assistant", text: string, checkpointRunId?: string) =>
  store.setState((prev) => ({
    ...prev,
    messages: [
      ...prev.messages,
      { id, role, text, createdAt: 1, order: prev.messages.length, checkpointRunId } as never
    ]
  }));

beforeEach(() => {
  restoreHistory.mockClear();
  const root = makeTempDirSync("mokun-undo-rewind-");
  const manager = new CheckpointManager(root, "chat-1");
  file = path.join(root, "plan.txt");
  writeFileSync(file, "original");
  store = new AgentStore();
  deps = {
    checkpointManager: manager,
    store,
    agentController: { truncateConversationHistory: () => restoreHistory }
  } as unknown as IpcServerDeps;
  run = manager.beginRun("agent");
  manager.recordBeforeWrite(file);
  writeFileSync(file, "by agent");
  manager.recordAfterWrite(file);
  say("u1", "user", "Rewrite the plan", run);
  say("a1", "assistant", "Done.");
});

describe("undoing a restored checkpoint", () => {
  it("brings the files, the conversation and the model's history back", () => {
    expect(rewindTo(deps, { runId: run })).toMatchObject({ draft: "Rewrite the plan" });
    expect(texts()).toEqual([]);
    expect(readFileSync(file, "utf8")).toBe("original");

    expect(undoRewind(deps, undefined)).toMatchObject({
      success: true,
      filesRestored: 1,
      draft: "Rewrite the plan"
    });

    expect(texts()).toEqual(["Rewrite the plan", "Done."]);
    expect(readFileSync(file, "utf8")).toBe("by agent");
    expect(restoreHistory).toHaveBeenCalledOnce();
    expect(undoRewind(deps, undefined).success).toBe(false);
  });

  it("puts the task list back to where the chat was cut, and the undo returns it", () => {
    const list = (...statuses: string[]) =>
      statuses.map((status, n) => ({ id: `${n}`, content: `Step ${n}`, status }));
    const writes = (id: string, todos: object[]) =>
      store.setState((prev) => ({
        ...prev,
        todos: todos as never,
        messages: prev.messages.map((message) =>
          message.id === id
            ? {
                ...message,
                toolCalls: [
                  {
                    id: `call-${id}`,
                    type: "function" as const,
                    function: { name: "update_todo_list", arguments: JSON.stringify({ todos }) }
                  }
                ]
              }
            : message
        )
      }));
    const shown = () => store.getState().todos.map((todo) => todo.status);
    writes("a1", list("in_progress", "pending"));
    const manager = deps.checkpointManager as CheckpointManager;
    const second = manager.beginRun("build");
    say("u2", "user", "Go on", second);
    say("a2", "assistant", "Built.");
    writes("a2", list("completed", "completed"));

    rewindTo(deps, { runId: second });
    expect(shown()).toEqual(["pending", "pending"]);
    undoRewind(deps, undefined);
    expect(shown()).toEqual(["completed", "completed"]);
    rewindTo(deps, { runId: run });
    expect(shown()).toEqual([]);
  });

  it("has the shown project page follow the files, both ways", async () => {
    const refreshAfterEdit = vi.fn(async () => undefined);
    const pane = {
      isOpen: () => true,
      state: () => ({ url: "http://127.0.0.1:8099/" }),
      refreshAfterEdit
    };
    const context = {
      deps: { ...deps, getBrowserPane: () => pane } as unknown as IpcServerDeps,
      broadcastState: vi.fn()
    };
    await handleGenerationAction(context, "previewRewind", { runId: run });
    expect(refreshAfterEdit).not.toHaveBeenCalled();
    await handleGenerationAction(context, "rewindTo", { runId: run });
    expect(refreshAfterEdit).toHaveBeenCalledTimes(1);
    await handleGenerationAction(context, "undoRewind", undefined);
    expect(refreshAfterEdit).toHaveBeenCalledTimes(2);
    await handleGenerationAction(context, "undoRewind", undefined);
    expect(refreshAfterEdit).toHaveBeenCalledTimes(2);
  });

  it("tells the user and the model which commits stay", async () => {
    const noteHarnessNotice = vi.fn();
    Object.assign(deps.agentController, { noteHarnessNotice });
    const git = (...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=Sam Example", "-c", "user.email=sam@example.com", ...args],
        { cwd: path.dirname(file), encoding: "utf8" }
      ).trim();
    git("init", "-q");
    git("add", "plan.txt");
    git("-c", "commit.gpgsign=false", "commit", "-qm", "Rewrite the plan in short");
    const hash = git("rev-parse", "--short", "HEAD");
    const context = { deps, broadcastState: vi.fn() };

    await handleGenerationAction(context, "rewindTo", { runId: run });

    const [notice, modelText] = noteHarnessNotice.mock.calls[0]!;
    expect(notice).toEqual({
      kind: "checkpoint_commits_stay",
      args: { commits: `${hash} Rewrite the plan in short` }
    });
    expect(modelText).toContain(hash);
    expect(modelText).not.toContain("Rewrite the plan");
  });

  it("is offered on the restore's notice until the next message", () => {
    rewindTo(deps, { runId: run });
    const row = rewindUndoRow(store);
    const { messages } = store.getState();
    expect(messages.find((message) => message.id === row)?.noticeKind).toBe("checkpoint_restored");
    const scope = { surface: "code", incognito: false, rewindUndoRow: row } as const;
    expect(messageActionsById(messages, scope).get(row!)).toEqual(["undoRewind"]);

    say("u2", "user", "Something else");

    expect(rewindUndoRow(store)).toBeUndefined();
    expect(undoRewind(deps, undefined).success).toBe(false);
  });

  it("asks before it writes over a file changed since", () => {
    rewindTo(deps, { runId: run });
    writeFileSync(file, "typed in another editor");

    expect(undoRewind(deps, undefined)).toMatchObject({
      success: false,
      changedFiles: ["plan.txt"]
    });
    expect(texts()).toEqual([]);

    expect(undoRewind(deps, { onChanged: "overwrite" }).success).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("by agent");
  });

  it("brings a conversation back whose turn changed no file", () => {
    const quiet = deps.checkpointManager as CheckpointManager;
    const second = quiet.beginRun("question");
    say("u2", "user", "What does the plan say?", second);
    say("a2", "assistant", "It lists three steps.");

    rewindTo(deps, { runId: second });
    expect(texts()).toEqual(["Rewrite the plan", "Done."]);

    expect(undoRewind(deps, undefined)).toMatchObject({ success: true, filesRestored: 0 });
    expect(texts()).toHaveLength(4);
    expect(readFileSync(file, "utf8")).toBe("by agent");
  });
});
