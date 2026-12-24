import { describe, expect, it } from "vitest";
import { resolveWorkspaceReadSeek } from "./workspace-read-seek-policy.js";

describe("resolveWorkspaceReadSeek", () => {
  it("auto-indentation when anchor_line alone (no limit)", () => {
    const r = resolveWorkspaceReadSeek({ anchor_line: 110 });
    expect(r).toEqual({ mode: "indentation", useIndentation: true });
  });

  it("slice seek when anchor_line + limit (honor the window)", () => {
    const r = resolveWorkspaceReadSeek({ anchor_line: 110, limit: 10 });
    expect(r).toEqual({ mode: "slice", offset: 110, useIndentation: false });
  });

  it("explicit indentation wins even with limit", () => {
    const r = resolveWorkspaceReadSeek({
      mode: "indentation",
      anchor_line: 110,
      limit: 10
    });
    expect(r).toEqual({ mode: "indentation", useIndentation: true });
  });

  it("explicit slice + anchor_line seeks via offset", () => {
    const r = resolveWorkspaceReadSeek({ mode: "slice", anchor_line: 50, limit: 20 });
    expect(r).toEqual({ mode: "slice", offset: 50, useIndentation: false });
  });

  it("explicit offset beats anchor-derived offset", () => {
    const r = resolveWorkspaceReadSeek({
      mode: "slice",
      anchor_line: 50,
      offset: 80,
      limit: 20
    });
    expect(r).toEqual({ mode: "slice", offset: 80, useIndentation: false });
  });

  it("plain read without anchor stays undefined mode", () => {
    const r = resolveWorkspaceReadSeek({ limit: 100 });
    expect(r).toEqual({ mode: undefined, useIndentation: false });
  });
});
