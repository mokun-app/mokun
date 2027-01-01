// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { RuntimePort } from "../application/project-port.js";
import { filterChoice, type ProjectTrustChoice } from "../domain/project-trust.js";
import { useProjectTrust } from "./use-project-trust.js";

const entry = (name: string) => ({
  server: { name, transport: "stdio", command: "npx", args: [name] },
  sourceKind: "project",
  sourcePath: "/garden/.mokun/mcp.json",
  commandSummary: `npx ${name}`,
  launchDigest: `digest-${name}`
});

const hook = (id: string) => ({ id, event: "Stop", command: `npm run ${id}`, on: true });

async function queueOf(names: string[], hookIds: string[] = []) {
  let waiting = names;
  let hooks = hookIds;
  const calls: Array<[string, unknown]> = [];
  const extras = () => ({
    hooks: hooks.length
      ? [{ id: "claude", state: "untrusted", hash: "h1", hooks: hooks.map(hook) }]
      : [],
    found: { agents: 1, commands: 0, skills: 0, denyRules: 0 }
  });
  const store = {
    executeRaw: vi.fn(async (method: string) => ({
      kind: "ok",
      result: method === "getProjectExtras" ? extras() : { pending: waiting.map(entry) }
    })),
    command: vi.fn(async (method: string, params: { name?: string; hookId?: string }) => {
      calls.push([method, params]);
      if (params.name === "gone") return { kind: "refused" };
      waiting = waiting.filter((name) => name !== params.name);
      if (method === "trustHookSource") hooks = [];
      hooks = hooks.filter((id) => id !== params.hookId);
      return { kind: "done", result: { success: true } };
    })
  } as unknown as RuntimePort;
  const { result, rerender } = renderHook(
    ({ root }: { root: string }) => useProjectTrust(store, true, [], { root, name: "garden" }),
    { initialProps: { root: "/garden" } }
  );
  await waitFor(() => expect(result.current.waiting.servers).toHaveLength(names.length));
  await waitFor(() => expect(result.current.found.agents).toBe(1));
  const pick = (...wanted: string[]): ProjectTrustChoice =>
    filterChoice(
      result.current.waiting,
      ({ name }) => wanted.includes(name),
      ({ id }) => wanted.includes(id)
    );
  return { queue: result, rerender, calls, pick };
}

const serverNames = (queue: { waiting: ProjectTrustChoice }) =>
  queue.waiting.servers.map(({ name }) => name);

describe("the question about what a project wants to start", () => {
  it("opens by itself once per project", async () => {
    const { queue, rerender } = await queueOf(["seeds"]);
    expect(queue.current.presented).toBe(true);
    act(() => queue.current.dismiss());
    expect(queue.current.presented).toBe(false);
    expect(serverNames(queue.current)).toEqual(["seeds"]);
    rerender({ root: "/kitchen" });
    await waitFor(() => expect(queue.current.presented).toBe(true));
  });

  it("starts the ticked ones, closes and keeps the rest waiting", async () => {
    const { queue, pick } = await queueOf(["seeds", "tools", "weather"]);
    await act(() => queue.current.start(pick("seeds", "weather")));
    expect(queue.current.presented).toBe(false);
    expect(serverNames(queue.current)).toEqual(["tools"]);
  });

  it("allows only the ticked hooks and switches blocked ones off", async () => {
    const { queue, pick, calls } = await queueOf([], ["lint", "test", "push"]);
    await act(() => queue.current.block(pick("push")));
    expect(queue.current.presented).toBe(true);
    await act(() => queue.current.start(pick("lint")));
    expect(queue.current.presented).toBe(false);
    expect(calls).toEqual([
      ["switchProjectHook", { hookId: "push", on: false }],
      ["trustHookSource", { sourceId: "claude", hash: "h1", hookIds: ["lint"] }]
    ]);
  });

  it("stays open for the ticked ones after blocking, and closes when nothing is left", async () => {
    const { queue, pick } = await queueOf(["seeds", "tools"]);
    await act(() => queue.current.block(pick("tools")));
    expect(queue.current.presented).toBe(true);
    await act(() => queue.current.block(pick("seeds")));
    expect(queue.current.presented).toBe(false);
  });

  it("stays open with the reason when a server is refused", async () => {
    const { queue, pick } = await queueOf(["gone", "seeds"]);
    await act(() => queue.current.start(pick("gone", "seeds")));
    expect(queue.current.presented).toBe(true);
    expect(queue.current.error).toBe("Could not trust gone");
    expect(queue.current.waiting.servers).toHaveLength(2);
  });
});
