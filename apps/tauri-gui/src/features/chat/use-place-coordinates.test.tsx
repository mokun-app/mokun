// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlacesResolveReply } from "../../domain/places.js";
import { resetPlaceCoordinatesForTests, usePlaceCoordinates } from "./use-place-coordinates.js";

const found: PlacesResolveReply = {
  success: true,
  coordinates: [
    { lat: 52.499, lng: 13.42 },
    { lat: 52.5, lng: 13.41 }
  ]
};

beforeEach(resetPlaceCoordinatesForTests);

describe("usePlaceCoordinates", () => {
  it("asks once per message and remembers the answer across remounts", async () => {
    const resolve = vi.fn().mockResolvedValue(found);
    const input = { messageId: "m1", count: 2, resolve, enabled: true };
    const first = renderHook(() => usePlaceCoordinates(input));
    expect(first.result.current.status).toBe("loading");
    await waitFor(() => expect(first.result.current.status).toBe("ready"));
    first.unmount();
    const second = renderHook(() => usePlaceCoordinates(input));
    expect(second.result.current.status).toBe("ready");
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith("m1");
  });

  it("shares one call between cards of the same message and ignores a new port identity", async () => {
    const resolve = vi.fn().mockResolvedValue(found);
    const view = renderHook(
      (props: { resolve: typeof resolve }) =>
        usePlaceCoordinates({ messageId: "m2", count: 2, enabled: true, ...props }),
      { initialProps: { resolve } }
    );
    view.rerender({ resolve: vi.fn().mockResolvedValue(found) });
    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("does not ask while the lookup is off", () => {
    const resolve = vi.fn().mockResolvedValue(found);
    const view = renderHook(() =>
      usePlaceCoordinates({ messageId: "m3", count: 2, resolve, enabled: false })
    );
    expect(view.result.current.status).toBe("idle");
    expect(resolve).not.toHaveBeenCalled();
  });

  it("starts asking when the lookup is switched on", async () => {
    const resolve = vi.fn().mockResolvedValue(found);
    const view = renderHook(
      (props: { enabled: boolean }) =>
        usePlaceCoordinates({ messageId: "m4", count: 2, resolve, ...props }),
      { initialProps: { enabled: false } }
    );
    view.rerender({ enabled: true });
    await waitFor(() => expect(view.result.current.status).toBe("ready"));
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("reports a refusal and asks again on the next mount unless nothing was found", async () => {
    const resolve = vi
      .fn()
      .mockResolvedValueOnce({ success: false, reason: "disabled" })
      .mockResolvedValue({ success: false, reason: "not_found" });
    const input = { messageId: "m5", count: 2, resolve, enabled: true };
    const first = renderHook(() => usePlaceCoordinates(input));
    await waitFor(() =>
      expect(first.result.current).toEqual({ status: "none", reason: "disabled" })
    );
    first.unmount();
    const second = renderHook(() => usePlaceCoordinates(input));
    await waitFor(() =>
      expect(second.result.current).toEqual({ status: "none", reason: "not_found" })
    );
    second.unmount();
    renderHook(() => usePlaceCoordinates(input));
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("turns a thrown call and an all-null answer into 'none'", async () => {
    const thrown = vi.fn().mockRejectedValue(new Error("offline"));
    const a = renderHook(() =>
      usePlaceCoordinates({ messageId: "m6", count: 2, resolve: thrown, enabled: true })
    );
    await waitFor(() => expect(a.result.current.status).toBe("none"));
    const empty = vi.fn().mockResolvedValue({ success: true, coordinates: [null, null] });
    const b = renderHook(() =>
      usePlaceCoordinates({ messageId: "m7", count: 2, resolve: empty, enabled: true })
    );
    await act(async () => {});
    expect(b.result.current).toEqual({ status: "none", reason: "not_found" });
  });
});
