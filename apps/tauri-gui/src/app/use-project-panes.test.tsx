// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RuntimePort } from "../application/project-port.js";
import { readSwitchOverrides, usePortPanes } from "./use-project-panes.js";

const own = { value: false, origin: "project" };
const follows = { value: true, origin: "global" };

describe("readSwitchOverrides", () => {
  it("reads who decides each switch from the switches of a listing", () => {
    expect(
      readSwitchOverrides({
        switches: { mcpEnabled: follows, skillsEnabled: own }
      })
    ).toEqual({ skillsOverridden: true, mcpOverridden: false });
    expect(
      readSwitchOverrides({
        switches: { mcpEnabled: own, skillsEnabled: follows }
      })
    ).toEqual({ skillsOverridden: false, mcpOverridden: true });
    expect(readSwitchOverrides({ skills: [] })).toBeNull();
  });
});

describe("usePortPanes overrides", () => {
  function port() {
    const switches = { mcpEnabled: follows, skillsEnabled: own };
    const command = vi.fn(async () => ({ kind: "done" as const, result: {} }));
    const store = {
      executeRaw: vi.fn(async (method: string) => ({
        kind: "ok" as const,
        id: "r",
        result: method === "listSkills" ? { skills: [], switches } : { skillsEnabled: false }
      })),
      execute: vi.fn(),
      command
    };
    return { store: store as unknown as RuntimePort, command };
  }

  it("sends the current settings whole with clearOverrides for the pane's own switches", async () => {
    const { store, command } = port();
    const { result } = renderHook(() => usePortPanes(store, { overrides: true }));
    await waitFor(() =>
      expect(result.current.overrides).toEqual({ skillsOverridden: true, mcpOverridden: false })
    );
    await act(async () => result.current.clearOverride("skills"));
    expect(command).toHaveBeenCalledWith("updateSettings", {
      settings: { skillsEnabled: false },
      clearOverrides: ["skillsEnabled"]
    });
    expect(result.current.settingsVersion).toBe(1);
  });

  it("asks for no overrides where the port is not a project's", async () => {
    const { store } = port();
    const { result } = renderHook(() => usePortPanes(store));
    await act(async () => void (await result.current.settings.load()));
    expect(result.current.overrides).toBeNull();
    expect(store.executeRaw).not.toHaveBeenCalledWith("listSkills", undefined);
  });
});
