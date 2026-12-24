import { describe, expect, it } from "vitest";
import { endsInNestedPipeline } from "./shell-nested-pipeline.js";

describe("endsInNestedPipeline", () => {
  it("sees a pipeline at the end of a trailing subshell or substitution assignment", () => {
    for (const command of [
      "(git log | head -5)",
      "(cd src && git log | head -5)",
      "cd app; (git log | head -5)",
      "x=$(git log | head -1)",
      'x="$(git log | head -1)"',
      "( (yes | head -1) )",
      "(cd a && (git log | head))"
    ]) {
      expect(endsInNestedPipeline(command), command).toBe(true);
    }
  });

  it("ignores pipes that are quoted, earlier, top-level, or not the whole last statement", () => {
    for (const command of [
      "git log | head",
      "(git log | head); ./x",
      "x=$(git log | head -1); ./x",
      "(echo 'a|b')",
      "(./x)",
      "(git log | head) || ./x",
      "echo $(git log | head -1) | ./x",
      "./x $(git log | head -1)",
      "()",
      ""
    ]) {
      expect(endsInNestedPipeline(command), command).toBe(false);
    }
  });
});
