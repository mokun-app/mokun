// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";

import { INITIAL_CHAT_STORE_VIEW } from "../application/chat-store-view.js";
import type { ChatStore } from "../application/chat-store.js";
import { projectScopedPort } from "../application/project-port.js";
import { useModelSettingsCommands } from "./use-model-settings-commands.js";
import { usePortPanes } from "./use-project-panes.js";

function recordedStore() {
  const command = vi.fn(async () => ({ kind: "done", result: { success: true } }));
  const store = {
    getSnapshot: () => INITIAL_CHAT_STORE_VIEW,
    executeRaw: vi.fn(async () => ({ kind: "ok", id: "1", result: {} })),
    execute: vi.fn(),
    command
  } as unknown as ChatStore;
  return { store, command };
}

const patch = { toonOutput: "on" };
const next = { themeId: "system", ...patch };

describe("the request of a settings save", () => {
  it("is the patch alone from the app's panes", async () => {
    const { store, command } = recordedStore();
    const { result } = renderHook(() =>
      useModelSettingsCommands(store, INITIAL_CHAT_STORE_VIEW, false)
    );
    await act(() => result.current.saveSettings(next, patch));
    expect(command.mock.calls).toEqual([["patchSettings", { patch }]]);
  });

  it("names the project and its scope from a project's pane", async () => {
    const { store, command } = recordedStore();
    const port = projectScopedPort(store, "p-atlas", "project");
    const { result } = renderHook(() => usePortPanes(port));
    await act(() => result.current.settings.save(next, patch));
    expect(command.mock.calls).toEqual([
      ["patchSettings", { patch, scope: "project" }, { projectId: "p-atlas" }]
    ]);
  });
});
