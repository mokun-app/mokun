import { afterEach, describe, expect, it, vi } from "vitest";
import * as toasts from "../application/toast-store.js";
import { stopFrontRuntime } from "./stop-front-runtime.js";

const stopRuntime = vi.hoisted(() => vi.fn<(connectionId: string) => Promise<void>>());
vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({ stopRuntime }));

describe("stopFrontRuntime", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps the connection and says why when the runtime still works", async () => {
    const toast = vi.spyOn(toasts, "showToast").mockImplementation(() => {});
    const released = vi.fn();
    stopRuntime.mockRejectedValueOnce("runtime_working: the runtime still holds work");
    await stopFrontRuntime("c1", released);
    expect(released).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.stringContaining("Work is still running"), {
      isError: true
    });
  });

  it("lets go after a stop, and after any other failure", async () => {
    const toast = vi.spyOn(toasts, "showToast").mockImplementation(() => {});
    const released = vi.fn();
    stopRuntime.mockResolvedValueOnce().mockRejectedValueOnce("connection not found");
    await stopFrontRuntime("c1", released);
    await stopFrontRuntime("c1", released);
    expect(released).toHaveBeenCalledTimes(2);
    expect(toast).not.toHaveBeenCalled();
  });
});
