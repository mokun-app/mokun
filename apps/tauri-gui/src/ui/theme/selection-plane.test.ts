import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  ""
);

/** Selector lists of the rules that set `user-select: <value>` (outside the resize drag lock). */
function selectorsSetting(value: "none" | "text"): string[] {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  return rules
    .filter(([, selector, body]) => {
      const text = body ?? "";
      return (
        new RegExp(`(?<!-webkit-)user-select:\\s*${value}\\s*;`).test(text) &&
        !(selector ?? "").includes("data-resizing")
      );
    })
    .flatMap(([, selector]) => (selector ?? "").split(",").map((entry) => entry.trim()));
}

describe("selection plane", () => {
  it("makes the shell unselectable and lets content regions opt back in", () => {
    const none = selectorsSetting("none");
    expect(none).toEqual(expect.arrayContaining(["html", "body", "button", "a[href]"]));
    const text = selectorsSetting("text");
    for (const selector of [
      "[data-selectable]",
      '[data-role="markdown"]',
      "pre",
      "input",
      "textarea",
      ".cm-editor",
      ".xterm"
    ]) {
      expect(text).toContain(selector);
    }
  });
});
