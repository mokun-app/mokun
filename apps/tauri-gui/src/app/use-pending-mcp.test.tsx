// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { RuntimePort } from "../application/project-port.js";
import { usePendingMcp } from "./use-pending-mcp.js";

const entry = (name: string) => ({
  server: { name, transport: "stdio", command: "npx", args: [name] },
  sourceKind: "project",
  sourcePath: "/garden/.mokun/mcp.json",
  commandSummary: `npx ${name}`,
  launchDigest: `digest-${name}`
});

async function queueOf(names: string[]) {
  let waiting = names;
  const store = {
    executeRaw: vi.fn(async () => ({ kind: "ok", result: { pending: waiting.map(entry) } })),
    command: vi.fn(async (_method: string, params: { name: string }) => {
      if (params.name === "gone") return { kind: "refused" };
      waiting = waiting.filter((name) => name !== params.name);
      return { kind: "done", result: { success: true } };
    })
  } as unknown as RuntimePort;
  const { result } = renderHook(() => usePendingMcp(store, true, []));
  await waitFor(() => expect(result.current.pending).toHaveLength(names.length));
  return result;
}

describe("the question about a project's servers", () => {
  it("starts the ticked ones, closes and keeps the rest waiting", async () => {
    const queue = await queueOf(["seeds", "tools", "weather"]);
    expect(queue.current.presented).toBe(false);
    act(() => queue.current.present());
    await act(() => queue.current.start(["seeds", "weather"]));
    expect(queue.current.presented).toBe(false);
    expect(queue.current.pending.map((server) => server.name)).toEqual(["tools"]);
  });

  it("stays open for the ticked ones after blocking, and closes when nothing is left", async () => {
    const queue = await queueOf(["seeds", "tools"]);
    act(() => queue.current.present());
    await act(() => queue.current.block(["tools"]));
    expect(queue.current.presented).toBe(true);
    await act(() => queue.current.block(["seeds"]));
    expect(queue.current.presented).toBe(false);
  });

  it("stays open with the reason when a server is refused", async () => {
    const queue = await queueOf(["seeds", "gone"]);
    act(() => queue.current.present());
    await act(() => queue.current.start(["gone", "seeds"]));
    expect(queue.current.presented).toBe(true);
    expect(queue.current.error).toBe("Could not trust gone");
    expect(queue.current.pending).toHaveLength(2);
  });

  it("closes without a decision", async () => {
    const queue = await queueOf(["seeds"]);
    act(() => queue.current.present());
    act(() => queue.current.dismiss());
    expect(queue.current.presented).toBe(false);
    expect(queue.current.pending).toHaveLength(1);
  });
});
