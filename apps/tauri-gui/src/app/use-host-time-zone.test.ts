// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatStore } from "../application/chat-store.js";
import { changedTimeZone, useHostTimeZone } from "./use-host-time-zone.js";

const zone = vi.hoisted(() => ({ now: "Europe/Berlin" as string | undefined }));
const setHostTimeZone = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  desktopBridgeAvailable: () => true
}));
vi.mock("../infrastructure/tauri/host-time-zone.js", () => ({
  readHostTimeZone: () => zone.now,
  setHostTimeZone
}));

function store() {
  const executeRaw = vi.fn().mockResolvedValue({ kind: "ok", id: "1", result: { success: true } });
  return { chatStore: { executeRaw } as unknown as ChatStore, executeRaw };
}

describe("changedTimeZone", () => {
  it("reports a zone only when it differs from what the shell was told", () => {
    expect(changedTimeZone("Europe/Berlin", "Europe/Berlin")).toBeNull();
    expect(changedTimeZone("Europe/Berlin", "Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(changedTimeZone(undefined, "Asia/Tokyo")).toBe("Asia/Tokyo");
    expect(changedTimeZone("Asia/Tokyo", undefined)).toBeNull();
  });
});

describe("useHostTimeZone", () => {
  beforeEach(() => {
    zone.now = "Europe/Berlin";
    setHostTimeZone.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("says nothing while the zone is the one the connection opened with", () => {
    const { chatStore, executeRaw } = store();
    renderHook(() => useHostTimeZone({ chatStore, ready: true }));
    window.dispatchEvent(new Event("focus"));
    expect(setHostTimeZone).not.toHaveBeenCalled();
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it("tells the shell about a changed zone on focus and asks for the status once", async () => {
    const { chatStore, executeRaw } = store();
    renderHook(() => useHostTimeZone({ chatStore, ready: true }));
    zone.now = "Asia/Tokyo";
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("focus"));
    await vi.waitFor(() => expect(executeRaw).toHaveBeenCalledTimes(1));
    expect(setHostTimeZone).toHaveBeenCalledTimes(1);
    expect(setHostTimeZone).toHaveBeenCalledWith("Asia/Tokyo");
    expect(executeRaw.mock.calls[0]?.[0]).toBe("getAgentsStatus");
  });

  it("does nothing before the runtime is ready", () => {
    const { chatStore } = store();
    renderHook(() => useHostTimeZone({ chatStore, ready: false }));
    zone.now = "Asia/Tokyo";
    window.dispatchEvent(new Event("focus"));
    expect(setHostTimeZone).not.toHaveBeenCalled();
  });
});
