// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { writeCodeWorkspace } from "../application/workspace-store.js";
import { useEnterCode } from "./use-code-workspace.js";

vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  openRecentWorkspace: vi.fn(async (recentId: string) => ({
    grantId: "g",
    name: "alpha",
    recentId,
    displayPath: "/work/alpha"
  })),
  prepareChatWorkspace: vi.fn()
}));

afterEach(() => writeCodeWorkspace(null));

describe("entering Code from the Chat Workspace", () => {
  it("opens the remembered folder without asking for anything", async () => {
    writeCodeWorkspace({ root: "/work/alpha", name: "alpha", recentId: "r1" });
    const adopt = vi.fn();
    const openStart = vi.fn();
    const { result } = renderHook(() => useEnterCode(true, adopt, openStart));
    expect(await result.current()).toBe(true);
    expect(adopt).toHaveBeenCalledWith(expect.objectContaining({ recentId: "r1", name: "alpha" }));
    expect(openStart).not.toHaveBeenCalled();
  });

  it("shows the start view, not a dialog, when no folder is remembered", async () => {
    const adopt = vi.fn();
    const openStart = vi.fn();
    const { result } = renderHook(() => useEnterCode(true, adopt, openStart));
    expect(await result.current()).toBe(false);
    expect(openStart).toHaveBeenCalledTimes(1);
    expect(adopt).not.toHaveBeenCalled();
  });
});
