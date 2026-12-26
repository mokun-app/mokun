import { describe, expect, it, vi } from "vitest";

import { ToolSurfaceState } from "./host-tool-surface-state.js";
import { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import type { RunControlEntry } from "./phases/run-control-types.js";
import {
  maybeRefreshToolsForContext,
  narratedUnregisteredTools,
  type ToolSurfaceHost
} from "./tool-surface.js";
import { RunHandleState } from "./host-run-state.js";
import { hostStub } from "./host-stub-test-support.js";

function runHandles(loopCtx: LoopTurnContext, canary: string): RunHandleState {
  const run = new RunHandleState();
  run.beginControls(canary);
  run.attachLoopCtx(loopCtx);
  return run;
}

function makeHost(registryNames: string[]): ToolSurfaceHost {
  return hostStub<ToolSurfaceHost>({
    activeRunControls: new Map<string, RunControlEntry>(),
    run: runHandles(new LoopTurnContext(), "cx-test-canary"),
    history: { getHistory: () => [{ role: "user", content: "fix the bug" }] },
    registry: { has: (name: string) => registryNames.includes(name) },
    recoveryCount: () => 0,
    recordRecovery: () => ({ allowed: true, attempt: 1 }),
    refreshToolsForContext: async () => true
  });
}

function toolRefreshControl(host: ToolSurfaceHost): RunControlEntry | undefined {
  return (
    host as unknown as { activeRunControls: Map<string, RunControlEntry> }
  ).activeRunControls.get("tool-refresh");
}

describe("tool refresh control", () => {
  it("is a structured recovery control, not free-form [SYSTEM: …] prose", async () => {
    const host = makeHost(["workspace_read"]);
    expect(await maybeRefreshToolsForContext(host, "narrated_missing_tool")).not.toBeNull();
    const entry = toolRefreshControl(host);
    const content = String(entry?.message.content ?? "");
    expect(content).not.toContain("[SYSTEM:");
    expect(content).toContain("Mokun refreshed the tool set");
    expect(content).not.toContain("enable_tool_group");
  });

  it("names a loader only when it is on the request", async () => {
    const withLoader = makeHost(["workspace_read", "enable_mcp_server"]);
    await maybeRefreshToolsForContext(withLoader, "tool_failure");
    expect(String(toolRefreshControl(withLoader)?.message.content ?? "")).toContain(
      "`enable_mcp_server`"
    );

    const without = makeHost(["workspace_read"]);
    await maybeRefreshToolsForContext(without, "tool_failure");
    expect(String(toolRefreshControl(without)?.message.content ?? "")).not.toContain(
      "enable_mcp_server"
    );
  });
});

describe("narrated unregistered tools", () => {
  const toolSurface = new ToolSurfaceState();
  toolSurface.setSubAgentTools([{ name: "web_collect" }, { name: "workspace_read" }] as never);
  const host = hostStub<ToolSurfaceHost>({
    ...makeHost(["workspace_read"]),
    toolSurface
  });

  it("reads the exact tool identifier in any language", () => {
    for (const text of [
      "I'll use web_collect for the listing.",
      "Je vais utiliser web_collect pour la liste.",
      "一覧には web_collect を使います。"
    ]) {
      expect(narratedUnregisteredTools(host, text), text).toEqual(["web_collect"]);
    }
  });

  it("ignores registered tools and names inside quotes or code fences", () => {
    expect(narratedUnregisteredTools(host, "workspace_read first.")).toEqual([]);
    expect(
      narratedUnregisteredTools(host, 'The user wrote "please run web_collect on it".')
    ).toEqual([]);
    expect(narratedUnregisteredTools(host, "```\nweb_collect({url})\n```")).toEqual([]);
  });
});

describe("tool refresh budget accounting", () => {
  it("charges nothing when the refresh fails or throws", async () => {
    for (const refresh of [
      async () => false,
      async () => {
        throw new Error("rerank boom");
      }
    ]) {
      const recordRecovery = vi.fn(() => ({ allowed: true, attempt: 1 }));
      const host = {
        ...makeHost(["workspace_read"]),
        refreshToolsForContext: refresh,
        recordRecovery
      };
      const result = await maybeRefreshToolsForContext(
        host as unknown as ToolSurfaceHost,
        "tool_failure"
      );
      expect(result).toBeNull();
      // A failed refresh must not burn one of the four rerank slots.
      expect(recordRecovery).not.toHaveBeenCalled();
    }
  });

  it("does not refresh at all when the budget is spent", async () => {
    const refreshToolsForContext = vi.fn(async () => true);
    const recordRecovery = vi.fn(() => ({ allowed: true, attempt: 5 }));
    const host = {
      ...makeHost(["workspace_read"]),
      refreshToolsForContext,
      recordRecovery,
      recoveryCount: () => 4
    };
    const result = await maybeRefreshToolsForContext(
      host as unknown as ToolSurfaceHost,
      "tool_failure"
    );
    expect(result).toBeNull();
    expect(refreshToolsForContext).not.toHaveBeenCalled();
    expect(recordRecovery).not.toHaveBeenCalled();
  });

  it("books exactly one attempt on a successful refresh", async () => {
    const recordRecovery = vi.fn(() => ({ allowed: true, attempt: 1 }));
    const host = { ...makeHost(["workspace_read"]), recordRecovery };
    const result = await maybeRefreshToolsForContext(
      host as unknown as ToolSurfaceHost,
      "narrated_missing_tool"
    );
    expect(result).not.toBeNull();
    expect(recordRecovery).toHaveBeenCalledTimes(1);
  });
});
