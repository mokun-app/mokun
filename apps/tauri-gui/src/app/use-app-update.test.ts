// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentToast, dismissToast } from "../application/toast-store.js";
import type { AppUpdateReport } from "../infrastructure/tauri/app-update.js";

const bridge = vi.hoisted(() => ({
  status: vi.fn(),
  check: vi.fn(),
  restart: vi.fn(),
  emit: undefined as undefined | ((report: unknown) => void)
}));

vi.mock("../infrastructure/tauri/app-update.js", () => ({
  appUpdateStatus: bridge.status,
  checkForAppUpdate: bridge.check,
  restartToUpdate: bridge.restart,
  listenAppUpdate: async (onReport: (report: unknown) => void) => {
    bridge.emit = onReport;
    return () => {};
  }
}));

import { useAppUpdate, withUpdateCommands } from "./use-app-update.js";

const NOTES = "## Fixed\n\n- A thing";
const idle: AppUpdateReport = { current: "1.0.0", status: { state: "idle" } };
const ready = (notes: string | null): AppUpdateReport => ({
  current: "1.0.0",
  status: { state: "ready", version: "1.1.0", notes }
});

beforeEach(() => {
  bridge.status.mockResolvedValue(idle);
  bridge.check.mockResolvedValue(idle);
  bridge.restart.mockResolvedValue(undefined);
});

afterEach(() => {
  dismissToast();
  vi.clearAllMocks();
});

async function mounted() {
  const hook = renderHook(() => useAppUpdate(true));
  await waitFor(() => expect(bridge.emit).toBeDefined());
  return hook;
}

describe("useAppUpdate with release notes", () => {
  it("announces a background update with What's new, which opens the dialog", async () => {
    const { result } = await mounted();
    act(() => bridge.emit?.(ready(NOTES)));
    expect(currentToast()?.action?.title).toBe("What’s new");
    act(() => currentToast()?.action?.run());
    expect(result.current.notesOpen).toBe(true);
    expect(result.current.ready).toEqual({ version: "1.1.0", notes: NOTES });
    expect(bridge.restart).not.toHaveBeenCalled();
  });

  it("opens the dialog straight away after a manual check that finds a ready update", async () => {
    // The shell emits the new state before it answers the check.
    bridge.check.mockImplementation(async () => {
      bridge.emit?.(ready(NOTES));
      return ready(NOTES);
    });
    const { result } = await mounted();
    act(() => result.current.checkForUpdates());
    await waitFor(() => expect(result.current.notesOpen).toBe(true));
    expect(currentToast()).toBeNull();
  });

  it("opens the dialog from Help > Restart to update; Later closes it and keeps the update", async () => {
    const { result } = await mounted();
    act(() => bridge.emit?.(ready(NOTES)));
    act(() => result.current.restart());
    expect(result.current.notesOpen).toBe(true);
    act(() => result.current.closeNotes());
    expect(result.current.notesOpen).toBe(false);
    expect(result.current.ready?.version).toBe("1.1.0");
    expect(bridge.restart).not.toHaveBeenCalled();
    act(() => result.current.restartNow());
    expect(bridge.restart).toHaveBeenCalledTimes(1);
  });
});

describe("useAppUpdate without release notes", () => {
  it("keeps a Restart toast that restarts", async () => {
    await mounted();
    act(() => bridge.emit?.(ready(null)));
    expect(currentToast()?.action?.title).toBe("Restart");
    act(() => currentToast()?.action?.run());
    expect(bridge.restart).toHaveBeenCalledTimes(1);
  });

  it("toasts after a manual check and restarts from the menu command", async () => {
    bridge.check.mockResolvedValue(ready(null));
    const { result } = await mounted();
    act(() => result.current.checkForUpdates());
    await waitFor(() => expect(currentToast()?.action?.title).toBe("Restart"));
    expect(result.current.notesOpen).toBe(false);
    act(() => result.current.restart());
    expect(bridge.restart).toHaveBeenCalledTimes(1);
    expect(result.current.notesOpen).toBe(false);
  });
});

describe("withUpdateCommands", () => {
  it("answers the two update commands and passes every other command on", () => {
    const dispatch = vi.fn();
    const update = { checkForUpdates: vi.fn(), restart: vi.fn() };
    const run = withUpdateCommands(dispatch, update);
    run("check-for-updates");
    run("restart-to-update");
    run("about");
    expect(update.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(update.restart).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls).toEqual([["about"]]);
  });
});
