// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fakePort } from "./browser-test-support.js";
import { useBrowserPicks } from "./use-browser-picks.js";

describe("useBrowserPicks", () => {
  it("lands an area's reference and its image in the composer, leaving full screen once", async () => {
    const port = fakePort();
    port.pickRegion = vi.fn(async () => ({
      success: true,
      id: "ref",
      image: { success: true, id: "img" }
    }));
    const adopt = vi.fn(() => ({ ok: true as const }));
    const afterAdopted = vi.fn();
    const { result } = renderHook(() =>
      useBrowserPicks(port, false, "s1", adopt, () => {}, afterAdopted)
    );
    act(() => result.current.pickArea({ x: 1, y: 2, width: 30, height: 40 }));
    await waitFor(() => expect(adopt).toHaveBeenCalledTimes(2));
    expect(port.pickRegion).toHaveBeenCalledWith({ x: 1, y: 2, width: 30, height: 40 });
    expect(adopt).toHaveBeenLastCalledWith({ success: true, id: "img" });
    expect(afterAdopted).toHaveBeenCalledTimes(1);
  });

  it("swallows the release that follows a pick so the page sees no stray mouse-up", async () => {
    const port = fakePort();
    const { result } = renderHook(() =>
      useBrowserPicks(
        port,
        true,
        "s1",
        () => ({ ok: true }),
        () => {},
        () => {}
      )
    );
    const pass = vi.fn();
    act(() => result.current.route({ kind: "down", x: 5, y: 6, button: "left" }, pass));
    act(() => result.current.route({ kind: "up", x: 5, y: 6, button: "left" }, pass));
    expect(port.pickElement).toHaveBeenCalledWith(5, 6);
    expect(pass).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.picking).toBe(true));
  });
});
