import { describe, expect, it } from "vitest";

import { toolCallSubjectPhrase } from "../agent/permission/permission-ask-subject.js";
import { renderBasePhrase } from "../display-catalog/render-phrase.js";
import { extractPermissionFacts } from "../permissions/permission-facts.js";
import { gitCallCommandLines } from "./git-call-command-lines.js";

const args = {
  action: "commit",
  commits: [
    { message: "price: round once\n\nWhy.", paths: ["src/price.ts"] },
    { message: "cart: add a total", paths: ["src/cart"] }
  ]
};

describe("what a series of commits is judged by", () => {
  it("shows every commit with its files in the dialog", () => {
    const text = renderBasePhrase(toolCallSubjectPhrase("git", args));
    for (const part of ["price: round once", "src/price.ts", "cart: add a total", "src/cart"]) {
      expect(text).toContain(part);
    }
  });

  it("gives the command rules one line per program, and the path rules every path", () => {
    expect(gitCallCommandLines("git", args)).toEqual([
      "git add -- src/price.ts",
      "git commit -m 'price: round once\n\nWhy.' -- src/price.ts",
      "git add -- src/cart",
      "git commit -m 'cart: add a total' -- src/cart"
    ]);
    expect(extractPermissionFacts("git", args).paths).toEqual(["src/price.ts", "src/cart"]);
  });
});
