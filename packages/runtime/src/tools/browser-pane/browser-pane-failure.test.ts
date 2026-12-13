import { describe, expect, it } from "vitest";
import { actionFailureReason, explainActionFailure } from "./browser-pane-failure.js";

function timeoutWith(...log: string[]): Error {
  return new Error(["locator.click: Timeout 5000ms exceeded.", "Call log:", ...log].join("\n"));
}

describe("actionFailureReason", () => {
  it("names the element that covers the target, from the latest retry", () => {
    const error = timeoutWith(
      "  - waiting for locator('#save')",
      '    - locator resolved to <button id="save">Save</button>',
      "  - attempting click action",
      "      - element is visible, enabled and stable",
      '      - <div class="backdrop"></div> intercepts pointer events',
      "    - retrying click action",
      "      - element is not enabled"
    );
    expect(actionFailureReason(error)).toBe("the element is disabled");
    expect(
      actionFailureReason(
        timeoutWith(
          "    - locator resolved to <button>Save</button>",
          '      - <div class="backdrop"></div> intercepts pointer events'
        )
      )
    ).toMatch(/^<div class="backdrop"><\/div> intercepts pointer events — dismiss it/);
  });

  it("explains a hidden target and a target that never appeared", () => {
    expect(
      actionFailureReason(
        timeoutWith("    - locator resolved to <li>Row</li>", "      - element is not visible")
      )
    ).toMatch(/not visible/);
    expect(actionFailureReason(timeoutWith("  - waiting for locator('#late')"))).toBe(
      "no matching element appeared"
    );
  });

  it("says nothing for an error without a call log", () => {
    expect(actionFailureReason(new Error("Target closed"))).toBeUndefined();
  });

  it("keeps urls in the reason free of tokens", () => {
    const reason = actionFailureReason(
      timeoutWith(
        '      - <a href="https://app.example.test/x?access_token=SECRET">go</a> intercepts pointer events'
      )
    );
    expect(reason).not.toContain("SECRET");
  });
});

describe("explainActionFailure", () => {
  it("appends the reason to the first error line without doubling its period", () => {
    const error = timeoutWith(
      "    - locator resolved to <button>Save</button>",
      "      - element is not enabled"
    );
    expect(explainActionFailure("Click failed", error, "Timeout 5000ms exceeded.")).toBe(
      "Click failed: Timeout 5000ms exceeded. Why: the element is disabled."
    );
    expect(explainActionFailure("Click failed", new Error("x"), "Target closed")).toBe(
      "Click failed: Target closed"
    );
  });
});
