/**
 * Remedy contract: every refusal the harness issues names a next call, and that
 * next call must pass the same real code that refused. A row that fails is a
 * contradiction between two rules, not a flaky test.
 */

import { renderRunControlState } from "./orchestrator/run-controls-render.js";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { handleShellTool } from "../tools/definitions/handlers/shell-tool-handlers.js";
import { killAllShellTasksForWorkspace } from "../tools/definitions/handlers/shell/shell-task-manager.js";
import { guardShellPackagePolicies } from "../tools/definitions/handlers/shell/shell-policies.js";
import { WorkspaceWriteTools } from "../tools/workspace-write.js";
import {
  buildCreateTargetExistsRefusal,
  resolveCreateOnExistingDisposition
} from "./orchestrator/create-on-existing-policy.js";
import { MAX_EXPLORE_ONLY_TURNS } from "./orchestrator/explore-budget-policy.js";
import { LoopTurnContext } from "./orchestrator/loop-turn-context.js";
import { partitionToolSnapshotMisses } from "./orchestrator/offered-surface-fidelity.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./orchestrator/tool-call-pre-guards.js";

const OFFERED = new Set(BUILTIN_TOOLS.map((tool) => tool.function.name));
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

async function freshRoot(): Promise<string> {
  const root = await makeTempDir("mokun-remedy-contract-");
  roots.push(root);
  return root;
}

function call(id: string, name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

function makeSink(): ToolGuardSink & { systemMessages: string[] } {
  const systemMessages: string[] = [];
  return {
    systemMessages,
    addToolMessage: vi.fn(),
    addSystemMessage: (content) => systemMessages.push(content),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    addStructuredControl: (_key, state) =>
      systemMessages.push(renderRunControlState(state, "verbose")),
    recordTurnFailed: vi.fn()
  };
}

async function runGuards(loopCtx: LoopTurnContext, sink: ToolGuardSink, calls: ProviderToolCall[]) {
  return filterRegularToolCalls({
    regularCalls: calls,
    spawnCallCount: 0,
    role: "main",
    loopCtx,
    preferredEditFormat: "replace",
    workspaceRoot: "/tmp",
    sink
  });
}

/** Tool names a refusal message points at, in backticks. */
function backtickedTools(message: string): string[] {
  return [...message.matchAll(/`([a-z][a-z0-9_]+)`/g)]
    .map((match) => match[1]!)
    .filter((name) => name.startsWith("workspace_") || name.startsWith("shell_"));
}

describe("shell wait -> shell_task wait", () => {
  it("lets a long sleep and a polling loop run; the advised wait passes, repeatedly, reporting timed_out_waiting", async () => {
    const root = await freshRoot();
    expect(guardShellPackagePolicies("sleep 30").blocked).toBeNull();
    const loop = "while true; do [ -f ready ] && exit 0; sleep 1; done";
    expect(guardShellPackagePolicies(loop).blocked).toBeNull();

    const started = JSON.parse(
      (await handleShellTool("shell_start", root, { command: "sleep 30" })) ?? "{}"
    ) as { success?: boolean; task_id?: string };
    expect(started.success).toBe(true);

    for (let attempt = 0; attempt < 3; attempt++) {
      const waited = JSON.parse(
        (await handleShellTool("shell_task", root, {
          action: "wait",
          task_id: started.task_id,
          timeout_ms: 100
        })) ?? "{}"
      ) as Record<string, unknown>;
      expect(waited.success).toBe(true);
      expect(waited.timed_out_waiting).toBe(true);
    }
  });
});

describe("workspace edit refusals -> advised edit", () => {
  it("ambiguous workspace_replace passes with replace_all on the same needle", async () => {
    const root = await freshRoot();
    await writeFile(path.join(root, "app.ts"), "x = 1;\nx = 1;\ny = 2;\n", "utf8");
    const tools = new WorkspaceWriteTools(root);
    const error = await tools.replace("app.ts", "x = 1;", "x = 9;").catch((e: unknown) => e);
    expect(String(error)).toContain("replace_all");
    const ok = await tools.replace("app.ts", "x = 1;", "x = 9;", { replaceAll: true });
    expect(ok.success).toBe(true);
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe(
      "x = 9;\nx = 9;\ny = 2;\n"
    );
  });

  it("workspace_create on an existing file refuses an empty payload and workspace_replace edits it", async () => {
    const root = await freshRoot();
    await writeFile(path.join(root, "page.html"), "<p>old</p>\n", "utf8");
    expect(resolveCreateOnExistingDisposition({ newContentChars: 0 })).toEqual({ action: "block" });
    expect(buildCreateTargetExistsRefusal("page.html").body).toContain("workspace_replace");
    const ok = await new WorkspaceWriteTools(root).replace("page.html", "<p>old</p>", "<p>new</p>");
    expect(ok.success).toBe(true);
  });
});

describe("loop steers -> advised call", () => {
  it("explore budget steer: the advised edit passes the same guards", async () => {
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    for (let i = 0; i <= MAX_EXPLORE_ONLY_TURNS; i++) {
      await runGuards(loopCtx, sink, [call(`s${i}`, "workspace_search", { query: "needle" })]);
    }
    const steer = sink.systemMessages.join("\n");
    expect(steer).toContain("discovery_stall");
    const advised = backtickedTools(steer);
    expect(advised.every((name) => OFFERED.has(name))).toBe(true);
    const edit = await runGuards(loopCtx, sink, [
      call("w", "workspace_replace", { path: "src/a.ts", old_string: "a", new_string: "b" })
    ]);
    expect(edit.regularCalls).toHaveLength(1);
  });

  it("read-loop steer: repairing the modified file passes", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.filesModifiedThisSession.set("src/a.ts", 1 as never);
    const sink = makeSink();
    for (let i = 0; i < 8; i++) {
      await runGuards(loopCtx, sink, [call(`r${i}`, "workspace_read", { path: "src/a.ts" })]);
    }
    expect(sink.systemMessages.join("\n")).toContain("src/a.ts");
    const edit = await runGuards(loopCtx, sink, [
      call("w", "workspace_replace", { path: "src/a.ts", old_string: "a", new_string: "b" })
    ]);
    expect(edit.regularCalls).toHaveLength(1);
  });
});

describe("surface miss -> advised tool is offered", () => {
  it("separates a restoreable surface miss from an unknown name", () => {
    const partition = partitionToolSnapshotMisses(
      ["workspace_write", "workspace_create"],
      () => false,
      OFFERED
    );
    expect(partition.knownMisses).toEqual(["workspace_create"]);
    expect(partition.unknownMisses).toEqual(["workspace_write"]);
  });

  it("every tool a refusal advises is in the builtin surface", () => {
    const messages = [buildCreateTargetExistsRefusal("a.ts").body];
    for (const message of messages) {
      expect(message).not.toBe("");
      for (const name of backtickedTools(message)) {
        if (name === "workspace_write") continue; // named only to say it does not exist
        expect(OFFERED.has(name), name).toBe(true);
      }
    }
  });
});
