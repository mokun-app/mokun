// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import { useIpcActions } from "./use-ipc-actions.js";
import { readPendingMcpServer } from "../domain/project-trust.js";
import { useProjectTrust } from "./use-project-trust.js";

const waiting = (name: string) => ({
  servers: [readPendingMcpServer({ server: { name }, launchDigest: "digest" })!],
  hooks: []
});

/**
 * The renderer may not name a host path: `src-tauri/src/renderer_paths.rs` refuses any request
 * that sets `workspaceRoot` on an MCP method. The runtime targets the focused chat itself.
 */
describe("Tauri MCP calls never carry workspaceRoot", () => {
  it("sends none on any MCP call", async () => {
    const calls: Array<[string, unknown]> = [];
    const store = {
      getSnapshot: () => ({ stream: { workspaceRoot: "/chats/p1" } }),
      executeRaw: vi.fn(async (method: string, params?: unknown) => {
        calls.push([method, params]);
        return {
          kind: "ok" as const,
          result: method === "getPendingMcpProjectServers" ? { pending: [] } : { servers: [] }
        };
      }),
      execute: vi.fn(async (method: string, params?: unknown) => {
        calls.push([method, params]);
        return true;
      }),
      command: vi.fn(async (method: string, params?: unknown) => {
        calls.push([method, params]);
        return { kind: "done" as const, result: { success: true } };
      })
    } as unknown as ChatStore;

    const ipc = renderHook(() => useIpcActions(store)).result.current.mcpActions;
    await ipc.list();
    await ipc.toggle("a", true, "project");
    await ipc.reconnect("a");
    await ipc.update("a", "{}", "project");
    await ipc.setDisabledTools("a", ["t"]);
    await ipc.addJson("{}", "project");
    await ipc.addJson("{}", "global");
    await ipc.remove("a");
    const pending = renderHook(() =>
      useProjectTrust(store, true, [], { root: "/chats/p1", name: null })
    );
    await waitFor(() =>
      expect(calls.some(([m]) => m === "getPendingMcpProjectServers")).toBe(true)
    );
    await act(async () => {
      await pending.result.current.start(waiting("a"));
      await pending.result.current.block(waiting("b"));
    });

    expect(calls.length).toBeGreaterThanOrEqual(11);
    for (const [method, params] of calls) {
      expect(JSON.stringify(params ?? null), method).not.toContain("workspaceRoot");
    }
    expect(calls).toContainEqual(["addMcpServer", { json: "{}", waitForAttach: false }]);
  });
});
