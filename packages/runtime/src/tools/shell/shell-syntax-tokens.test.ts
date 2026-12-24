import { describe, expect, it } from "vitest";
import { isShellSyntaxToken } from "./shell-syntax-tokens.js";

describe("shell-syntax-tokens", () => {
  it("recognizes redirection tokens", () => {
    expect(isShellSyntaxToken("2>&1")).toBe(true);
    expect(isShellSyntaxToken(">&1")).toBe(true);
    expect(isShellSyntaxToken(">/dev/null")).toBe(true);
    expect(isShellSyntaxToken("|")).toBe(true);
  });

  it("does not treat package names as shell syntax", () => {
    expect(isShellSyntaxToken("lodash@4.17.21")).toBe(false);
    expect(isShellSyntaxToken("@types/node")).toBe(false);
  });
});
