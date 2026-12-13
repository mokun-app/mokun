import { describe, expect, it, vi } from "vitest";
import { runCanvasPointerProbe, runClickInteractions } from "./interactions.js";
import type { BrowserVerifyPage } from "./evaluate.js";

function mockPage(
  clickImpl: (selector: string, options: { timeout: number; force?: boolean }) => Promise<void>
): BrowserVerifyPage {
  return {
    evaluate: async () => undefined,
    waitForTimeout: async () => undefined,
    click: clickImpl,
    keyboard: {
      down: async () => undefined,
      up: async () => undefined,
      press: async () => undefined
    }
  };
}

describe("runClickInteractions effect", () => {
  function pageWithDom(states: string[]): BrowserVerifyPage {
    let reads = 0;
    return {
      ...mockPage(async () => undefined),
      evaluate: async () => states[Math.min(reads++, states.length - 1)]
    };
  }

  it("flags a click that leaves the page byte-identical", async () => {
    const results = await runClickInteractions(
      pageWithDom(["10:1", "10:1"]),
      [{ selector: ".tab-item:nth-child(3)" }],
      8_000
    );
    expect(results[0]).toMatchObject({ success: true, effect: "none" });
    expect(results[0]?.note).toContain("dead");
  });

  it("stays quiet when the click changed the page", async () => {
    const results = await runClickInteractions(
      pageWithDom(["10:1", "12:7"]),
      [{ selector: ".tab-item:nth-child(3)" }],
      8_000
    );
    expect(results[0]).toEqual({ selector: ".tab-item:nth-child(3)", success: true });
  });
});

describe("runClickInteractions", () => {
  it("retries with force when the control exists but is not visible", async () => {
    const click = vi.fn(async (_selector: string, options: { force?: boolean }) => {
      if (!options.force) {
        throw new Error("locator.click: Timeout 8000ms exceeded.\nElement is not visible");
      }
    });
    const results = await runClickInteractions(
      mockPage(click),
      [{ selector: "#orbitsToggle" }],
      8_000
    );
    expect(results).toEqual([{ selector: "#orbitsToggle", success: true }]);
    expect(click).toHaveBeenCalledTimes(2);
    expect(click.mock.calls[1]?.[1]).toMatchObject({ force: true });
  });

  it("does not force-retry missing selectors", async () => {
    const click = vi.fn(async () => {
      throw new Error("locator.click: Timeout 8000ms exceeded.\nwaiting for locator('#missing')");
    });
    const results = await runClickInteractions(mockPage(click), [{ selector: "#missing" }], 8_000);
    expect(results[0]?.success).toBe(false);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("skips compound auto-clicks when no match is visible", async () => {
    const click = vi.fn(async () => {
      throw new Error("locator.click: Timeout 8000ms exceeded.\nElement is not visible");
    });
    const page = {
      ...mockPage(click),
      evaluate: async () => "none"
    };
    const results = await runClickInteractions(
      page,
      [
        {
          selector:
            "button, [role='button'], .btn, input[type='button'], input[type='submit'], a.btn"
        }
      ],
      8_000
    );
    expect(results[0]?.success).toBe(true);
    expect(results[0]?.skipped).toBe(true);
    expect(click).not.toHaveBeenCalled();
  });

  it("clicks the first visible match of a compound selector", async () => {
    const click = vi.fn(async () => undefined);
    const page = {
      ...mockPage(click),
      evaluate: async () => "clicked"
    };
    const results = await runClickInteractions(
      page,
      [{ selector: "button, [role='button'], .btn" }],
      8_000
    );
    expect(results).toEqual([{ selector: "button, [role='button'], .btn", success: true }]);
    expect(click).not.toHaveBeenCalled();
  });
});

describe("runCanvasPointerProbe", () => {
  it("dispatches pointerdown/move/up when a canvas is present", async () => {
    const evaluate = vi.fn(async (expr: unknown) => {
      if (typeof expr === "string" && expr.includes("PointerEvent")) return true;
      return undefined;
    });
    const page = {
      ...mockPage(async () => undefined),
      evaluate,
      waitForTimeout: vi.fn(async () => undefined)
    };
    await expect(runCanvasPointerProbe(page)).resolves.toEqual({ ran: true });
    expect(evaluate).toHaveBeenCalled();
  });

  it("reports ran:false when no canvas is present", async () => {
    const page = {
      ...mockPage(async () => undefined),
      evaluate: vi.fn(async () => false)
    };
    await expect(runCanvasPointerProbe(page)).resolves.toEqual({ ran: false });
  });
});
