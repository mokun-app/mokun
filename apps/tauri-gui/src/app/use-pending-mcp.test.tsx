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
      waiting = waiting.filter((name) => name !== params.name);
      return { kind: "done", result: { success: true } };
    })
  } as unknown as RuntimePort;
  const { result } = renderHook(() => usePendingMcp(store, true, []));
  await waitFor(() => expect(result.current.pending).toHaveLength(names.length));
  return result;
}

describe("the questions about a project's servers", () => {
  it("asks about the next server after Not now, and keeps the postponed one waiting", async () => {
    const queue = await queueOf(["seeds", "tools", "weather"]);
    expect(queue.current.presented).toBeNull();

    act(() => queue.current.present());
    expect(queue.current.presented?.name).toBe("seeds");
    act(() => queue.current.dismiss());
    expect(queue.current.presented?.name).toBe("tools");
    await act(() => queue.current.trust("tools"));
    expect(queue.current.presented?.name).toBe("weather");
    act(() => queue.current.dismiss());

    expect(queue.current.presented).toBeNull();
    expect(queue.current.pending.map((server) => server.name)).toEqual(["seeds", "weather"]);
    act(() => queue.current.present());
    expect(queue.current.presented?.name).toBe("seeds");
  });

  it("ends the round when the dialog is closed", async () => {
    const queue = await queueOf(["seeds", "tools"]);
    act(() => queue.current.present());
    act(() => queue.current.dismissPresentation());
    expect(queue.current.presented).toBeNull();
    expect(queue.current.pending).toHaveLength(2);
  });
});
