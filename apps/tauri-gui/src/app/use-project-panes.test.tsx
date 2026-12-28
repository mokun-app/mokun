// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RuntimePort } from "../application/project-port.js";
import { usePortPanes } from "./use-project-panes.js";

const own = { value: false, origin: "project" };
const follows = { value: true, origin: "global" };

describe("usePortPanes own switches", () => {
  function port() {
    const switches = { mcpEnabled: follows, skillsEnabled: own };
    const command = vi.fn(async () => ({ kind: "done" as const, result: {} }));
    const store = {
      executeRaw: vi.fn(async (method: string) => ({
        kind: "ok" as const,
        id: "r",
        result:
          method === "listSkills"
            ? { skills: [], switches }
            : method === "listMcpServers"
              ? { servers: [{ name: "notes", projectEnabled: false }] }
              : { skillsEnabled: false }
      })),
      execute: vi.fn(),
      command
    };
    return { store: store as unknown as RuntimePort, command };
  }

  it("gives back only the named switch, without reading or writing the settings", async () => {
    const { store, command } = port();
    const { result } = renderHook(() => usePortPanes(store, { overrides: true }));
    await waitFor(() => expect([...(result.current.own?.keys ?? [])]).toEqual(["skillsEnabled"]));
    // A connector the project switched off marks its section like a switch of its own does.
    await waitFor(() => expect([...result.current.ownSections]).toEqual(["skills", "mcp"]));
    await act(async () => result.current.own?.followApp("skillsEnabled"));
    expect(command).toHaveBeenCalledWith("patchSettings", {
      patch: {},
      clearOverrides: ["skillsEnabled"]
    });
    expect(result.current.settingsVersion).toBe(1);
  });

  it("asks for no overrides where the port is not a project's", async () => {
    const { store } = port();
    const { result } = renderHook(() => usePortPanes(store));
    await act(async () => void (await result.current.settings.load()));
    expect(result.current.own).toBeNull();
    expect(store.executeRaw).not.toHaveBeenCalledWith("listSkills", undefined);
  });
});
