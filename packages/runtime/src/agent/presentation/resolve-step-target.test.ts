import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { makeWorkspaceGrant } from "../../tools/definitions/handlers/sandbox-roots.js";
import { AgentEventBridge } from "../event-bridge/agent-event-bridge.js";
import { AgentStore } from "../store/agent-store.js";
import type { AgentEventHandler, AnyAgentEvent, EventSubscription } from "../events.js";
import { resolveStepTarget, resolveStepTargetPath } from "./resolve-step-target.js";

const chatRoot = makeTempDirSync("step-target-chat-");
const folder = makeTempDirSync("step-target-folder-");
const chat = {
  workspaceRoot: chatRoot,
  grants: [makeWorkspaceGrant("working-folder", folder, "write")]
};
const code = { workspaceRoot: folder, grants: [] };

describe("resolveStepTargetPath", () => {
  it("resolves a relative read into the chat's working folder", () => {
    expect(resolveStepTargetPath("workspace_read", { path: "notes/plan.md" }, chat)).toBe(
      path.join(folder, "notes", "plan.md")
    );
  });

  it("resolves a write whose file does not exist yet, and keeps the file of a document address", () => {
    expect(resolveStepTargetPath("workspace_create", { path: "new/page.html" }, chat)).toBe(
      path.join(folder, "new", "page.html")
    );
    expect(resolveStepTargetPath("workspace_read", { path: "Report.pdf#p=4" }, chat)).toBe(
      path.join(folder, "Report.pdf")
    );
  });

  it("resolves under the workspace root in code mode", () => {
    expect(
      resolveStepTargetPath("workspace_edit_anchored", { files: [{ path: "src/a.ts" }] }, code)
    ).toBe(path.join(folder, "src", "a.ts"));
    expect(resolveStepTargetPath("workspace_read", { paths: ["src/b.ts"] }, code)).toBe(
      path.join(folder, "src", "b.ts")
    );
  });

  it("omits a path outside every root", () => {
    expect(
      resolveStepTargetPath("workspace_read", { path: "../../etc/hosts" }, code)
    ).toBeUndefined();
    expect(
      resolveStepTargetPath("workspace_read", { path: "/definitely/elsewhere/x.md" }, chat)
    ).toBeUndefined();
  });

  it("omits calls that name several files, a scope or a command", () => {
    expect(
      resolveStepTargetPath("workspace_read", { paths: ["a.md", "b.md"] }, chat)
    ).toBeUndefined();
    expect(
      resolveStepTargetPath("workspace_move", { from: "a.md", to: "b.md" }, chat)
    ).toBeUndefined();
    expect(
      resolveStepTargetPath("workspace_search", { pattern: "needle", path: "src" }, chat)
    ).toBeUndefined();
    expect(resolveStepTargetPath("shell_exec", { command: "cat a.md" }, chat)).toBeUndefined();
  });
});

describe("resolveStepTarget", () => {
  it("says a write-registry subject is written and any other named file read", () => {
    expect(resolveStepTarget("workspace_create", { path: "new/page.html" }, chat)).toEqual({
      path: path.join(folder, "new", "page.html"),
      access: "write"
    });
    expect(resolveStepTarget("workspace_read", { path: "notes/plan.md" }, chat)).toEqual({
      path: path.join(folder, "notes", "plan.md"),
      access: "read"
    });
    expect(resolveStepTarget("workspace_read", { paths: ["a.md", "b.md"] }, chat)).toBeUndefined();
  });

  it("names the file a workspace_append writes, never the file its from copies", () => {
    expect(
      resolveStepTarget("workspace_append", { path: "deck.html", from: "kit/title.html" }, chat)
    ).toEqual({ path: path.join(folder, "deck.html"), access: "write" });
  });
});

class FakeOrchestrator {
  private handler: AgentEventHandler | null = null;
  on(handler: AgentEventHandler): EventSubscription {
    this.handler = handler;
    return { unsubscribe: () => (this.handler = null) };
  }
  emit(event: AnyAgentEvent): void {
    this.handler?.(event);
  }
}

describe("running step target on the live rail", () => {
  function harness() {
    const store = new AgentStore({ messages: [] });
    const orchestrator = new FakeOrchestrator();
    const bridge = new AgentEventBridge(
      orchestrator as never,
      store,
      0,
      {},
      undefined,
      chatRoot,
      null
    );
    bridge.fileLinkGrants = () => chat.grants;
    bridge.attach();
    orchestrator.emit({ type: "turn_started", orchestratorId: "main" });
    const step = () =>
      store.getState().liveTurnPresentation?.steps.find((s) => s.toolCallId === "call-1");
    return { orchestrator, step };
  }
  const args = JSON.stringify({ path: "notes/plan.md" });

  it("carries the absolute file while the tool runs and drops it when the step settles", () => {
    const { orchestrator, step } = harness();
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_read",
      toolCallId: "call-1",
      arguments: args
    });
    expect(step()?.phase).toBe("running");
    expect(step()?.targetPath).toBe("notes/plan.md");
    expect(step()?.resolvedPath).toBe(path.join(folder, "notes", "plan.md"));
    expect(step()?.resolvedAccess).toBe("read");

    orchestrator.emit({
      type: "tool_result",
      orchestratorId: "main",
      toolName: "workspace_read",
      toolCallId: "call-1",
      arguments: args,
      output: "1: # Plan"
    });
    expect(step()?.phase).toBe("completed");
    expect(step()?.resolvedPath).toBeUndefined();
    expect(step()?.resolvedAccess).toBeUndefined();
  });

  it("waits for the complete arguments of a streamed call", () => {
    const { orchestrator, step } = harness();
    const streamed = (chars: number) =>
      orchestrator.emit({
        type: "content",
        orchestratorId: "main",
        toolCalls: [
          {
            id: "call-1",
            type: "function",
            function: { name: "workspace_read", arguments: args.slice(0, chars) }
          }
        ]
      });
    streamed(args.length - 6);
    expect(step()?.resolvedPath).toBeUndefined();
    streamed(args.length);
    orchestrator.emit({
      type: "tool_call",
      orchestratorId: "main",
      toolName: "workspace_read",
      toolCallId: "call-1",
      arguments: args
    });
    expect(step()?.resolvedPath).toBe(path.join(folder, "notes", "plan.md"));
  });
});
