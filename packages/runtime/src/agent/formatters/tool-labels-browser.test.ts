import { describe, expect, it } from "vitest";
import { renderBasePhrase } from "../presentation/display-catalog/render-phrase.js";
import { browserActionPhrase } from "./tool-labels-browser.js";
import { describeBrowserCallForApproval } from "./tool-labels-browser-approval.js";

const browserActionLabel = (args: Record<string, unknown>) =>
  renderBasePhrase(browserActionPhrase(args));

describe("browserActionPhrase", () => {
  it("names page and tab actions", () => {
    expect(browserActionLabel({ action: "navigate", url: "https://example.com/a" })).toBe(
      "opening example.com/a"
    );
    expect(browserActionLabel({ action: "click", name: "Sign in" })).toBe("clicking “Sign in”");
    expect(browserActionLabel({ action: "tabs" })).toBe("looking at open tabs");
    expect(browserActionLabel({ action: "new_tab", url: "http://localhost:3000" })).toBe(
      "opening localhost:3000 in a new tab"
    );
    expect(browserActionLabel({ action: "new_tab" })).toBe("opening a new tab");
    expect(browserActionLabel({ action: "switch_tab", value: "1" })).toBe("switching tabs");
    expect(browserActionLabel({ action: "close_tab" })).toBe("closing a tab");
    expect(browserActionLabel({})).toBe("using the browser");
  });
});

describe("describeBrowserCallForApproval", () => {
  const page = {
    url: "https://shop.example.com/checkout?session=secret#pay",
    tabs: [
      { id: "tab-1", title: "Docs", url: "https://docs.example.com/", active: false },
      { id: "tab-2", title: "Checkout", url: "https://shop.example.com/checkout", active: true }
    ]
  };

  it("names the action, its exact target and the open page without query or fragment", () => {
    expect(
      describeBrowserCallForApproval({ action: "click", role: "button", name: "Pay now" }, page)
    ).toBe("Click button “Pay now”\non shop.example.com/checkout");
    expect(describeBrowserCallForApproval({ action: "click", x: "120", y: 40 }, page)).toBe(
      "Click the point (120, 40)\non shop.example.com/checkout"
    );
    expect(describeBrowserCallForApproval({ action: "press", key: "Enter" })).toBe(
      "Press Enter\n(no page is open yet)"
    );
  });

  it("describes the target the handler resolves, not the friendliest key", () => {
    // A selector wins over role+name at execution, so the dialog names the selector.
    expect(
      describeBrowserCallForApproval(
        { action: "click", selector: "#delete-account", role: "button", name: "Cancel" },
        page
      )
    ).toBe("Click the element “#delete-account”\non shop.example.com/checkout");
    expect(describeBrowserCallForApproval({ action: "click", text: "Next", nth: 2 }, page)).toBe(
      "Click the text “Next” (match 3)\non shop.example.com/checkout"
    );
  });

  it("shows typed text, replacement and submit", () => {
    expect(
      describeBrowserCallForApproval(
        {
          action: "fill",
          role: "textbox",
          name: "Email",
          value: "a@b.c",
          clear: true,
          submit: "true"
        },
        page
      )
    ).toBe(
      "Type “a@b.c” into textbox “Email”, replacing its content, then press Enter\non shop.example.com/checkout"
    );
    expect(describeBrowserCallForApproval({ action: "type", text: "hello" }, page)).toBe(
      "Type “hello” into the focused field\non shop.example.com/checkout"
    );
  });

  it("shows the full destination of a navigation and resolves tabs", () => {
    expect(
      describeBrowserCallForApproval({ action: "goto", url: "https://example.com/a?b=1" }, page)
    ).toBe("Open https://example.com/a?b=1");
    expect(describeBrowserCallForApproval({ action: "close_tab", value: "docs" }, page)).toBe(
      "Close tab “Docs” (docs.example.com)"
    );
    expect(describeBrowserCallForApproval({ action: "switch_tab", value: "tab-9" }, page)).toBe(
      "Switch to tab “tab-9” (no such tab)"
    );
  });

  it("strips invisible and bidi-reordering characters from model-written text", () => {
    expect(
      describeBrowserCallForApproval(
        { action: "type", role: "textbox", name: "IBAN\u202e", value: "DE00\u200b12" },
        page
      )
    ).toBe("Type “DE0012” into textbox “IBAN”\non shop.example.com/checkout");
  });

  it("says when a call cannot run instead of inventing a target", () => {
    expect(describeBrowserCallForApproval({ action: "click" }, page)).toBe(
      "Click (no usable target — the call will fail)\non shop.example.com/checkout"
    );
    expect(describeBrowserCallForApproval({ action: "dance" })).toBe(
      "Unknown browser action “dance”"
    );
  });
});
