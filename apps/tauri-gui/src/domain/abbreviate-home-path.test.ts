import { describe, expect, it } from "vitest";
import { abbreviateHomePath } from "./abbreviate-home-path.js";

describe("abbreviateHomePath", () => {
  it("replaces a home prefix with ~", () => {
    expect(abbreviateHomePath("/Users/dev/Developer/mokun", "/Users/dev")).toBe(
      "~/Developer/mokun"
    );
    expect(abbreviateHomePath("/Users/dev", "/Users/dev")).toBe("~");
  });

  it("leaves paths outside home unchanged", () => {
    expect(abbreviateHomePath("/opt/mokun", "/Users/dev")).toBe("/opt/mokun");
    expect(abbreviateHomePath("/Users/dev/dev", null)).toBe("/Users/dev/dev");
  });

  it("handles Windows-style homes case-insensitively", () => {
    expect(abbreviateHomePath("C:\\Users\\Dev\\dev", "C:\\Users\\dev")).toBe("~\\dev");
  });
});
