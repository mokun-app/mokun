// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { WorkspaceState } from "../application/workspace-store.js";
import { useGoneFolder } from "./use-code-workspace.js";

const bridge = vi.hoisted(() => ({
  listRecentWorkspaces: vi.fn(),
  openRecentWorkspace: vi.fn(),
  prepareChatWorkspace: vi.fn()
}));
vi.mock("../infrastructure/tauri/desktop-bridge.js", () => bridge);

const stored: WorkspaceState = {
  root: "/home/ada/garden",
  name: "garden",
  recentId: "lease-garden",
  chat: false
};

function start(surface: "code" | "chat", workspace: WorkspaceState, listed: string[]) {
  localStorage.setItem("mokun.surface", JSON.stringify(surface));
  bridge.listRecentWorkspaces.mockResolvedValue(listed.map((id) => ({ id })));
  bridge.prepareChatWorkspace.mockResolvedValue({
    grantId: "grant-chat",
    name: "Chat Workspace",
    displayPath: "/home/ada/.config/mokun/Chat Workspace",
    recentId: "lease-chat"
  });
  const setWorkspace = vi.fn();
  const openStart = vi.fn();
  renderHook(() => useGoneFolder(workspace, setWorkspace, openStart));
  return { setWorkspace, openStart };
}

afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

describe("a start in a folder that is gone", () => {
  it("asks for another folder on Code", async () => {
    const { setWorkspace, openStart } = start("code", stored, ["lease-other"]);
    await waitFor(() => expect(openStart).toHaveBeenCalledTimes(1));
    expect(setWorkspace).toHaveBeenCalledWith(null);
  });

  it("moves to the Chat Workspace on Chat", async () => {
    const { setWorkspace, openStart } = start("chat", stored, []);
    await waitFor(() =>
      expect(setWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ recentId: "lease-chat", chat: true })
      )
    );
    expect(openStart).not.toHaveBeenCalled();
  });

  it("stays in a folder that is still there", async () => {
    const { setWorkspace, openStart } = start("code", stored, ["lease-garden"]);
    await waitFor(() => expect(bridge.listRecentWorkspaces).toHaveBeenCalled());
    await Promise.resolve();
    expect(setWorkspace).not.toHaveBeenCalled();
    expect(openStart).not.toHaveBeenCalled();
  });

  it("never looks up a folder opened since", () => {
    const { chat: _checked, ...opened } = stored;
    start("code", opened, []);
    expect(bridge.listRecentWorkspaces).not.toHaveBeenCalled();
  });
});
