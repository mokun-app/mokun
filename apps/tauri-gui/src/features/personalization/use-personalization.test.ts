// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { usePersonalization } from "./use-personalization.js";

describe("usePersonalization", () => {
  it("saves nothing when the record cannot be read, and says so", async () => {
    const save = vi.fn(async () => {});
    const actions = { load: async () => null, save };
    const hook = renderHook(() => usePersonalization(actions));
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    act(() => hook.result.current.update({ preferredName: "Robin" }));
    await waitFor(() => expect(hook.result.current.error).not.toBeNull());
    expect(save).not.toHaveBeenCalled();
  });
});
