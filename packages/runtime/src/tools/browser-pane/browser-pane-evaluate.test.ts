import { describe, expect, it, vi } from "vitest";
import type { CDPSession } from "playwright";

import { evaluateInPage } from "./browser-pane-evaluate.js";

function fakeCdp(): { session: CDPSession; send: ReturnType<typeof vi.fn> } {
  const send = vi.fn(async () => ({}));
  return { session: { send } as unknown as CDPSession, send };
}

describe("evaluateInPage", () => {
  it("returns the value by value", async () => {
    const cdp = fakeCdp();
    cdp.send.mockResolvedValueOnce({ result: { type: "number", value: 3 } });
    expect(await evaluateInPage(cdp.session, "1+2")).toEqual({ ok: true, value: 3 });
    expect(cdp.send).toHaveBeenCalledWith(
      "Runtime.evaluate",
      expect.objectContaining({
        expression: "1+2",
        awaitPromise: true,
        replMode: true
      })
    );
  });

  it("reports a thrown expression as an error", async () => {
    const cdp = fakeCdp();
    cdp.send.mockResolvedValueOnce({
      exceptionDetails: { exception: { description: "ReferenceError: nope is not defined" } }
    });
    expect(await evaluateInPage(cdp.session, "nope")).toEqual({
      ok: false,
      error: "ReferenceError: nope is not defined"
    });
  });

  it("reports a rejected CDP call as an error", async () => {
    const cdp = fakeCdp();
    cdp.send.mockRejectedValueOnce(new Error("Target closed"));
    expect(await evaluateInPage(cdp.session, "1")).toEqual({ ok: false, error: "Target closed" });
  });
});
