// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useDesignPresentation } from "./use-design-presentation.js";

describe("useDesignPresentation", () => {
  it("keeps the device and zoom of each design while the other is shown", () => {
    const { result, rerender } = renderHook(({ id }) => useDesignPresentation(id), {
      initialProps: { id: "p1" }
    });
    act(() => result.current.setDevice("phone"));
    act(() => result.current.setZoom(0.5));
    rerender({ id: "p2" });
    expect([result.current.device, result.current.zoom]).toEqual(["fit", "fit"]);
    act(() => result.current.setDevice("tablet"));
    rerender({ id: "p1" });
    expect([result.current.device, result.current.zoom]).toEqual(["phone", 0.5]);
  });
});
