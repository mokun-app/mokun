import { describe, expect, it, vi } from "vitest";

import { assertIpcMethodAuthorized } from "../method-risk-map.js";
import { runtimeProcessor } from "./runtime-processor.js";

describe("releaseRuntime", () => {
  const lifecycle = (kept: boolean) => ({
    identity: vi.fn(),
    release: vi.fn(() => kept),
    requestStarted: vi.fn(() => () => {}),
    work: vi.fn(() => "idle" as const),
    tasks: vi.fn(() => false),
    ending: vi.fn(() => false)
  });

  it("answers what the lifetime owner decided", async () => {
    for (const kept of [true, false]) {
      const port = lifecycle(kept);
      const action = await runtimeProcessor({ runtimeLifecycle: port }).handle(
        "releaseRuntime",
        undefined
      );
      expect(action).toEqual({ handled: true, result: { kept } });
      expect(port.release).toHaveBeenCalledTimes(1);
    }
  });

  it("keeps nothing without a lifetime owner and leaves other methods alone", async () => {
    const processor = runtimeProcessor({});
    expect(await processor.handle("releaseRuntime", undefined)).toEqual({
      handled: true,
      result: { kept: false }
    });
    expect(await processor.handle("cancel", undefined)).toEqual({ handled: false });
  });

  it("is refused to a phone on either surface", () => {
    for (const surface of ["chat", "code"] as const) {
      expect(() =>
        assertIpcMethodAuthorized("releaseRuntime", "companion", undefined, surface)
      ).toThrow(/not allowed for companion/);
    }
  });
});
