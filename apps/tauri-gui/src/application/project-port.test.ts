import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  PROJECT_ADDRESSED_METHODS,
  appScopedPort,
  projectScopedPort,
  type RuntimePort
} from "./project-port.js";

function fakeStore() {
  const calls: Array<{ method: string; params: unknown; options: unknown }> = [];
  const store = {
    executeRaw: vi.fn(async (method: string, params?: unknown, options?: unknown) => {
      calls.push({ method, params, options });
      return { kind: "ok" as const, id: "r", result: {} };
    }),
    execute: vi.fn(),
    command: vi.fn(async (method: string, params?: unknown, options?: unknown) => {
      calls.push({ method, params, options });
      return { kind: "done" as const, result: {} };
    })
  };
  return { store: store as unknown as RuntimePort, calls };
}

describe("projectScopedPort", () => {
  it("names the project by id on a project-addressed method and sends no path", async () => {
    const { store, calls } = fakeStore();
    const port = projectScopedPort(store, "p1");
    await port.executeRaw("listMemories", { maxResults: 5 });
    await port.command("updateSettings", { settings: {} });
    expect(await port.execute("getSettings")).toBe(true);
    for (const call of calls) {
      expect((call.options as { projectId?: string }).projectId).toBe("p1");
      expect(JSON.stringify(call.params ?? null)).not.toContain("workspaceRoot");
    }
  });

  it("leaves a method that is not about one project alone", async () => {
    const { store, calls } = fakeStore();
    await projectScopedPort(store, "p1").executeRaw("setFolderIndexPaused", { paused: true });
    expect(calls[0]?.options).toBeUndefined();
  });

  it("makes a project's switch writes its own override and leaves reads as the effective view", async () => {
    const { store, calls } = fakeStore();
    const port = projectScopedPort(store, "p1", "project");
    await port.executeRaw("listSkills", undefined);
    await port.command("addMcpServer", { json: "{}" });
    await port.command("updateSettings", { settings: {}, clearOverrides: ["mcpEnabled"] });
    await port.command("updateSettings", { settings: {}, scope: "global" });
    expect(calls.map((call) => (call.params as { scope?: string } | undefined)?.scope)).toEqual([
      undefined,
      "project",
      "project",
      "global"
    ]);
    expect((calls[2]?.params as { clearOverrides?: string[] }).clearOverrides).toEqual([
      "mcpEnabled"
    ]);
  });

  it("lists the same methods as the native table", () => {
    const native = readFileSync(
      new URL("../../src-tauri/src/project_addressing.rs", import.meta.url),
      "utf8"
    );
    const block = /PROJECT_ADDRESSED_METHODS: &\[&str\] = &\[([^\]]*)\]/u.exec(native)?.[1] ?? "";
    const names = [...block.matchAll(/"(\w+)"/gu)].map((match) => match[1]);
    expect(new Set(names)).toEqual(PROJECT_ADDRESSED_METHODS);
  });
});

describe("projectScopedPort with the project scope", () => {
  it("scopes the settings read and the switch writes, leaves other calls alone", async () => {
    const { store, calls } = fakeStore();
    const port = projectScopedPort(store, null, "project");
    await port.executeRaw("getSettings", undefined);
    await port.command("updateSettings", { settings: { skillsEnabled: false } });
    await port.executeRaw("listSkills", undefined);
    expect(calls.map((call) => (call.params as { scope?: string } | undefined)?.scope)).toEqual([
      "project",
      "project",
      undefined
    ]);
  });
});

describe("appScopedPort", () => {
  it("asks for the app's own view and names no project", async () => {
    const { store, calls } = fakeStore();
    const port = appScopedPort(store);
    await port.executeRaw("listSkills", undefined);
    await port.executeRaw("listMcpServers", undefined);
    await port.command("updateSettings", { settings: { skillsEnabled: false } });
    await port.executeRaw("deleteSkill", { id: "x" });
    expect(calls.map((call) => (call.params as { scope?: string } | undefined)?.scope)).toEqual([
      "global",
      "global",
      "global",
      undefined
    ]);
    for (const call of calls) expect(call.options).toBeUndefined();
  });
});
