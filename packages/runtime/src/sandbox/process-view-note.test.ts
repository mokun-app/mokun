import { describe, expect, it } from "vitest";

import { processViewNote } from "./process-view-note.js";

describe("a contained command that lists processes", () => {
  it("is told that the list leaves out what runs outside the sandbox", () => {
    const note = processViewNote("sandbox-exec", "lsof -nP -iTCP:4310 -sTCP:LISTEN || true");
    expect(note).toContain("`lsof`");
    expect(note).toContain("may still be running");
    expect(processViewNote("bwrap", "cd app && ps aux | grep node")).toContain("`ps`");
  });

  it("is told nothing outside a sandbox that hides them, or when it only names one", () => {
    expect(processViewNote(undefined, "lsof -i :4310")).toBe("");
    expect(processViewNote("srt-win", "ps")).toBe("");
    expect(processViewNote("sandbox-exec", "grep -rn 'lsof' docs")).toBe("");
  });
});
