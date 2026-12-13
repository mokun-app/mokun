import { describe, expect, it } from "vitest";
import {
  historyReach,
  readDesignPageHistory,
  readDesignPageStepFailure,
  stepFailureStalesHistory
} from "./design-page-history.js";

const change = (id: string, source: "user" | "model" = "model") => ({
  id,
  source,
  kind: source === "user" ? "edit" : "run",
  label: `change ${id}`,
  startedAt: 5
});

describe("readDesignPageHistory", () => {
  it("reads both lists newest first, with the flags", () => {
    const history = readDesignPageHistory({
      success: true,
      changes: [change("r2", "user"), change("r1")],
      redo: [change("r3")],
      busy: false,
      intact: true
    });
    expect(history?.changes.map((entry) => entry.id)).toEqual(["r2", "r1"]);
    expect(history?.changes[0]).toMatchObject({ source: "user", kind: "edit" });
    expect(history?.redo.map((entry) => entry.id)).toEqual(["r3"]);
    expect(history).toMatchObject({ busy: false, intact: true });
  });

  it("drops malformed entries and reads a runtime without the flags as intact and idle", () => {
    const history = readDesignPageHistory({
      success: true,
      changes: [{ label: "no id" }, null, change("r1")]
    });
    expect(history?.changes.map((entry) => entry.id)).toEqual(["r1"]);
    expect(history).toMatchObject({ redo: [], busy: false, intact: true });
  });

  it("has no history for a refused answer", () => {
    expect(readDesignPageHistory({ success: false, code: "page_not_found" })).toBeNull();
    expect(readDesignPageHistory(null)).toBeNull();
  });
});

describe("historyReach", () => {
  const history = (patch: Partial<NonNullable<ReturnType<typeof readDesignPageHistory>>>) => ({
    changes: [change("r2")],
    redo: [change("r3")],
    busy: false,
    intact: true,
    ...patch
  });

  it("offers the newest change each way", () => {
    expect(historyReach(history({}))).toMatchObject({
      undo: { id: "r2" },
      redo: { id: "r3" }
    });
  });

  it("offers nothing for an empty list, a running chat or a page that left its history", () => {
    expect(historyReach(history({ changes: [], redo: [] }))).toEqual({ undo: null, redo: null });
    expect(historyReach(history({ busy: true }))).toEqual({ undo: null, redo: null });
    expect(historyReach(history({ intact: false }))).toEqual({ undo: null, redo: null });
    expect(historyReach(null)).toEqual({ undo: null, redo: null });
  });
});

describe("readDesignPageStepFailure", () => {
  it("reads the runtime's localized text and code of a refused step", () => {
    expect(
      readDesignPageStepFailure({ success: false, code: "stale", error: "Page changed." })
    ).toEqual({ text: "Page changed.", code: "stale" });
    expect(readDesignPageStepFailure({ success: false })).toEqual({ text: null, code: null });
  });

  it("is no failure for a step that landed", () => {
    expect(readDesignPageStepFailure({ success: true, modifiedAtMs: 4 })).toBeNull();
  });

  it("reads the lists again after a failure that says they are out of date", () => {
    expect(stepFailureStalesHistory({ text: null, code: "stale" })).toBe(true);
    expect(stepFailureStalesHistory({ text: null, code: "nothing_to_undo" })).toBe(true);
    expect(stepFailureStalesHistory({ text: null, code: "save_failed" })).toBe(false);
  });
});
