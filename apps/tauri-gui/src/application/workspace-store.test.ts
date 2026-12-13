import { describe, expect, it } from "vitest";
import {
  isCodeWorkspace,
  readCodeWorkspace,
  readWorkspace,
  workspaceFromSelection,
  workspaceNameFromPath,
  writeCodeWorkspace,
  writeWorkspace
} from "./workspace-store.js";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string): string | null => map.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      map.set(key, value);
    },
    removeItem: (key: string): void => {
      map.delete(key);
    },
    raw: map
  };
}

describe("workspace-store", () => {
  it("derives names from posix and windows paths", () => {
    expect(workspaceNameFromPath("/Users/a/proj")).toBe("proj");
    expect(workspaceNameFromPath("C:\\Users\\a\\proj\\")).toBe("proj");
    expect(workspaceNameFromPath("proj")).toBe("proj");
  });

  it("round-trips a selection", () => {
    const storage = memoryStorage();
    expect(readWorkspace(storage)).toBeNull();
    writeWorkspace(workspaceFromSelection("/tmp/ws"), storage);
    expect(readWorkspace(storage)).toEqual({ root: "/tmp/ws", name: "ws" });
    writeWorkspace(null, storage);
    expect(readWorkspace(storage)).toBeNull();
  });

  it("persists the durable native lease alongside the display-only root", () => {
    const storage = memoryStorage();
    const selection = {
      grantId: "one-shot",
      name: "raytracing",
      displayPath: "/Users/a/raytracing",
      recentId: "lease-1"
    };
    writeWorkspace(workspaceFromSelection(selection), storage);
    expect(readWorkspace(storage)).toEqual({
      root: "/Users/a/raytracing",
      name: "raytracing",
      recentId: "lease-1"
    });
    // The one-shot grant never persists — reconnects replay the lease.
    expect(storage.raw.get("mokun.workspace")).not.toContain("one-shot");
  });

  it("treats malformed or empty storage as absent", () => {
    const storage = memoryStorage();
    storage.setItem("mokun.workspace", "{not json");
    expect(readWorkspace(storage)).toBeNull();
    storage.setItem("mokun.workspace", JSON.stringify({ root: "" }));
    expect(readWorkspace(storage)).toBeNull();
    storage.setItem("mokun.workspace", JSON.stringify({ root: "C:\\repo" }));
    expect(readWorkspace(storage)).toEqual({ root: "C:\\repo", name: "repo" });
  });

  it("no-ops without storage (server/SSR)", () => {
    expect(readWorkspace(null)).toBeNull();
    expect(() => writeWorkspace(workspaceFromSelection("/tmp/ws"), null)).not.toThrow();
  });

  it("keeps Code's folder apart from the window's and marks the Chat Workspace", () => {
    const storage = memoryStorage();
    writeCodeWorkspace({ root: "/Users/a/app", name: "app", recentId: "lease-code" }, storage);
    writeWorkspace(
      { root: "/data/Chat Workspace", name: "Chat", recentId: "lease-chat", chat: true },
      storage
    );
    expect(readCodeWorkspace(storage)).toEqual({
      root: "/Users/a/app",
      name: "app",
      recentId: "lease-code"
    });
    expect(readWorkspace(storage)?.chat).toBe(true);
  });

  it("runs Code only in a leased folder that is not the Chat Workspace", () => {
    expect(isCodeWorkspace({ root: "/a", name: "a", recentId: "l" }, true)).toBe(true);
    expect(isCodeWorkspace({ root: "/a", name: "a", recentId: "l", chat: true }, true)).toBe(false);
    expect(isCodeWorkspace({ root: "/chat-project", name: "p" }, true)).toBe(false);
    expect(isCodeWorkspace({ root: "/a", name: "a" }, false)).toBe(true);
  });
});
