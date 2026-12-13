import { describe, expect, it } from "vitest";
import { renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import { describeBrowserCallForApproval } from "./tool-labels-browser-approval.js";
import { browserActionPhrase } from "./tool-labels-browser.js";

const page = {
  url: "https://shop.test/cart?token=secret",
  tabs: [{ id: "tab-1", title: "Cart", url: "https://shop.test/cart", active: true }]
};
const approve = (args: Record<string, unknown>, at = page) =>
  describeBrowserCallForApproval(args, at);
const label = (args: Record<string, unknown>) => renderBasePhrase(browserActionPhrase(args));

describe("approval of the newer actions", () => {
  it("names hover, drag and the click options exactly", () => {
    expect(approve({ action: "hover", target: { role: "link", name: "Menu" } })).toBe(
      "Hover over link “Menu”\non shop.test/cart"
    );
    expect(approve({ action: "drag", target: { ref: "e1" }, to: { text: "Trash" } })).toBe(
      "Drag the element “e1” to the text “Trash”\non shop.test/cart"
    );
    expect(approve({ action: "drag", target: { ref: "e1" } })).toContain("Drag (it needs");
    expect(
      approve({
        action: "click",
        target: { ref: "e2" },
        options: { button: "right", count: 2, modifiers: ["cmd"] }
      })
    ).toBe("Right-click the element “e2”, 2 times, holding Meta\non shop.test/cart");
    expect(approve({ action: "click", target: { ref: "e2" }, options: { count: 2 } })).toContain(
      "Double-click"
    );
  });

  it("shows what set_value writes", () => {
    const field = { role: "textbox", name: "Note" };
    expect(approve({ action: "set_value", target: field, value: "Leave at door" })).toBe(
      "Set textbox “Note” to “Leave at door”\non shop.test/cart"
    );
    expect(approve({ action: "set_value", target: { ref: "e3" }, value: true })).toContain(
      "Turn the element “e3” on"
    );
    expect(
      approve({ action: "set_value", target: { ref: "e3" }, value: ["Red", "Blue"] })
    ).toContain("Select Red, Blue in");
    expect(approve({ action: "set_value", target: field })).toContain("no usable field or value");
  });

  it("describes viewport emulation and find", () => {
    expect(
      approve({ action: "viewport", viewport: { preset: "mobile", color_scheme: "dark" } })
    ).toBe("Change the page viewport: mobile, dark\non shop.test/cart");
    expect(approve({ action: "viewport", viewport: {} })).toContain("nothing to change");
    expect(approve({ action: "find", query: "cart" })).toContain("Look for elements");
  });
});

describe("approval of a batch", () => {
  it("lists every step as it would read on its own, on the open page", () => {
    const text = approve({
      action: "batch",
      steps: [
        { action: "type", target: { role: "textbox", name: "Coupon" }, value: "SAVE5" },
        { action: "click", target: { role: "button", name: "Apply" } },
        { action: "screenshot" }
      ]
    });
    expect(text).toBe(
      [
        "Run 3 browser steps in order:",
        "1. Type “SAVE5” into textbox “Coupon”",
        "2. Click button “Apply”",
        "3. Take a screenshot",
        "on shop.test/cart"
      ].join("\n")
    );
  });

  it("names the destination when the first step opens a page, and flags unusable steps", () => {
    const text = approve({
      action: "batch",
      steps: [{ action: "navigate", url: "https://b.test/login" }, { action: "dance" }, "x"]
    });
    expect(text).toContain("1. Open https://b.test/login");
    expect(text).toContain("2. Unknown browser action “dance”");
    expect(text).toContain("3. Browser action without an action name");
    expect(text).not.toContain("shop.test");
    expect(approve({ action: "batch" })).toContain("no steps given");
  });
});

describe("activity labels of the newer actions", () => {
  it("reads the nested target and counts a batch", () => {
    expect(label({ action: "hover", target: { name: "Menu" } })).toBe("hovering over “Menu”");
    expect(label({ action: "click", target: { name: "Pay" } })).toBe("clicking “Pay”");
    expect(label({ action: "set_value", target: { ref: "e4" } })).toBe("setting “e4”");
    expect(label({ action: "find", query: "x" })).toBe("looking for something on the page");
    expect(label({ action: "viewport" })).toBe("changing the window size");
    expect(label({ action: "batch", steps: [{ action: "press" }, { action: "press" }] })).toBe(
      "doing 2 steps in the browser"
    );
    expect(label({ action: "batch" })).toBe("doing several steps in the browser");
  });
});
