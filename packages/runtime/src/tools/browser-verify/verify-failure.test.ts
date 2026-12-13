import { describe, expect, it } from "vitest";
import {
  describeVerifyFailure,
  markPostClick,
  type VerifyFailureInputs
} from "./verify-failure.js";
import { runClickInteractions } from "./interactions.js";
import type { BrowserVerifyPage } from "./evaluate.js";

const none: VerifyFailureInputs = {
  postInteractionConsole: false,
  console: false,
  evaluate: [],
  click: [],
  fill: [],
  keyboard: [],
  postEvaluate: []
};

describe("describeVerifyFailure", () => {
  it("blames the failed post_click_evaluate, not keyboard, when clicks all passed", () => {
    const message = describeVerifyFailure({
      ...none,
      click: [
        { selector: ".tab", success: true },
        { selector: "[data-ex]", success: true }
      ],
      postEvaluate: [{ expression: "document.hidden", label: "panel open", success: false }]
    });
    expect(message).toBe("post_click_evaluate 1 (panel open) failed");
    expect(message).not.toMatch(/keyboard/);
  });

  it("names the failing click by position and selector with its reason", () => {
    const message = describeVerifyFailure({
      ...none,
      click: [
        { selector: ".a", success: true },
        { selector: ".b", success: false, error: "Timeout 8000ms exceeded.\nwaiting for locator" }
      ]
    });
    expect(message).toBe("click 2 (.b) failed: Timeout 8000ms exceeded.");
  });

  it("returns nothing when nothing failed", () => {
    expect(describeVerifyFailure(none)).toBeUndefined();
  });
});

describe("runClickInteractions reporting", () => {
  it("records an entry for every requested click, empty selectors included", async () => {
    const clicked: string[] = [];
    const page: BrowserVerifyPage = {
      evaluate: async () => undefined,
      waitForTimeout: async () => undefined,
      click: async (selector) => {
        clicked.push(selector);
      },
      keyboard: {
        down: async () => undefined,
        up: async () => undefined,
        press: async () => undefined
      }
    };
    const results = await runClickInteractions(
      page,
      [{ selector: ".tab" }, { selector: "  " }, { selector: "[data-ex]" }],
      8_000
    );
    expect(results.map((r) => r.success)).toEqual([true, false, true]);
    expect(clicked).toEqual([".tab", "[data-ex]"]);
  });
});

describe("markPostClick", () => {
  it("tags post-interaction checks without touching their outcome", () => {
    expect(markPostClick([{ expression: "x", success: false, error: "no" }])).toEqual([
      { expression: "x", success: false, error: "no", phase: "post_click" }
    ]);
  });
});
