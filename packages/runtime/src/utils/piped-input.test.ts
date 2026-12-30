import { describe, expect, it } from "vitest";

import { promptWithInput, withoutInputMarks } from "./piped-input.js";

describe("piped input in a message", () => {
  it("stands behind the task between marks", () => {
    expect(promptWithInput("count them", "three boats\n")).toBe(
      "count them\n\n<stdin>\nthree boats\n</stdin>"
    );
    expect(promptWithInput("", "count the boats\n")).toBe("count the boats");
    expect(promptWithInput("count them", " \n")).toBe("count them");
  });

  it("is read without the marks", () => {
    expect(withoutInputMarks(promptWithInput("count them", "three boats"))).toBe(
      "count them\n\nthree boats"
    );
  });

  it("leaves a text alone that only mentions them", () => {
    const text = "What does <stdin> mean?\n\n<stdin>\nis a mark";
    expect(withoutInputMarks(text)).toBe(text);
  });
});
