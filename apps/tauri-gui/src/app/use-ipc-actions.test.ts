// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import type { RuntimePort } from "../application/project-port.js";
import { useIpcActions } from "./use-ipc-actions.js";

describe("useIpcActions", () => {
  it("hands out the same object across renders, so loads keyed on it run once", () => {
    const port = {} as RuntimePort;
    const hook = renderHook(() => useIpcActions(port));
    const first = hook.result.current;
    hook.rerender();
    expect(hook.result.current).toBe(first);
  });
});
