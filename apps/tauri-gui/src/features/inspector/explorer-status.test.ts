import { describe, expect, it } from "vitest";
import { explorerStatus, explorerStatusCopy } from "./explorer-status.js";
import type { DirListing } from "./explorer-tree.js";

const ready: DirListing = {
  status: "ready",
  entries: [{ path: "a", name: "a", isDirectory: false }]
};
const base = { hasRoot: true, query: "", results: null, searchFailed: false, root: ready };

describe("explorerStatus", () => {
  it("shows rows (no status) for a listed root and for filter hits", () => {
    expect(explorerStatus(base)).toBeNull();
    expect(explorerStatus({ ...base, query: "a", results: [{ path: "a" }] })).toBeNull();
  });

  it("names the state of the filter", () => {
    expect(explorerStatus({ ...base, query: "a" })).toBe("searching");
    expect(explorerStatus({ ...base, query: "a", results: [] })).toBe("noMatches");
    expect(explorerStatus({ ...base, query: "a", results: [], searchFailed: true })).toBe(
      "searchFailed"
    );
  });

  it("names a missing, unreadable or still-loading root", () => {
    expect(explorerStatus({ ...base, hasRoot: false })).toBe("noRoot");
    expect(explorerStatus({ ...base, root: { status: "error", entries: [] } })).toBe("readFailed");
    expect(explorerStatus({ ...base, root: undefined })).toBe("scanning");
    expect(explorerStatus({ ...base, root: { status: "loading", entries: [] } })).toBe("scanning");
    // A refresh over rows already shown keeps them.
    expect(explorerStatus({ ...base, root: { ...ready, status: "loading" } })).toBeNull();
  });

  it("has copy for every state", () => {
    expect(explorerStatusCopy("scanning").title).toBe("Scanning project");
    expect(explorerStatusCopy("noMatches").glyph).toBe("magnifying-glass");
  });
});
