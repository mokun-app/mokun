import { describe, expect, it } from "vitest";

import { journalFromJson } from "./backup-restore-journal.js";

describe("journalFromJson", () => {
  it("reads a well-formed journal as written", () => {
    const journal = {
      state: "applying",
      files: [
        { dest: "a.json", undo: "0" },
        { dest: "b.json", undo: null }
      ],
      sessionsSnapshot: true,
      sessionsTouched: false,
      memory: { existed: true, aside: "memory.aside" }
    };
    expect(journalFromJson(journal)).toEqual(journal);
  });

  it("keeps the readable entries of a damaged journal so the undo still runs", () => {
    expect(
      journalFromJson({
        state: "bogus",
        files: [{ dest: "a.json", undo: 5 }, "junk", { undo: "1" }, null],
        memory: "x"
      })
    ).toEqual({
      state: "applying",
      files: [{ dest: "a.json", undo: null }],
      sessionsSnapshot: false,
      sessionsTouched: false,
      memory: null
    });
  });

  it("reads nothing without a files list", () => {
    expect(journalFromJson({ state: "done" })).toBeNull();
    expect(journalFromJson([])).toBeNull();
  });
});
