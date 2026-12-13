import { describe, expect, it } from "vitest";

import type { BrowserVerifyPage } from "./evaluate.js";
import { explainSelectorFailure } from "./selector-diagnosis.js";

function pageProbing(result: unknown): BrowserVerifyPage {
  return { evaluate: async () => result, waitForTimeout: async () => undefined } as never;
}

const timeout = new Error("page.click: Timeout 8000ms exceeded.\nCall log:\n  - waiting for #save");

describe("explainSelectorFailure", () => {
  it("drops the call log and reports zero matches with the nearest controls", async () => {
    const message = await explainSelectorFailure(
      pageProbing({
        count: 0,
        visible: 0,
        nearest: [
          { role: "button", text: "Speichern" },
          { role: "link", text: "Zurück" }
        ]
      }),
      "#save",
      timeout
    );
    expect(message).toBe(
      'page.click: Timeout 8000ms exceeded. — selector matches 0 elements. Nearest controls: button "Speichern", link "Zurück"'
    );
  });

  it("counts an ambiguous selector and its visible matches", async () => {
    const message = await explainSelectorFailure(
      pageProbing({ count: 3, visible: 1, nearest: [] }),
      ".item",
      timeout
    );
    expect(message).toContain("selector matches 3 elements, 1 visible");
  });

  it("falls back to the first line when the page cannot be probed", async () => {
    const page = {
      evaluate: async () => {
        throw new Error("closed");
      }
    } as unknown as BrowserVerifyPage;
    expect(await explainSelectorFailure(page, "#x", timeout)).toBe(
      "page.click: Timeout 8000ms exceeded."
    );
  });
});
