import { describe, expect, it } from "vitest";
import { readAppUpdateReport } from "./app-update.js";

describe("readAppUpdateReport", () => {
  it("reads every state the shell emits", () => {
    expect(readAppUpdateReport({ current: "0.1.0", status: { state: "upToDate" } })).toEqual({
      current: "0.1.0",
      status: { state: "upToDate" }
    });
    expect(
      readAppUpdateReport({
        current: "0.1.0",
        status: { state: "downloading", version: "0.2.0", done: 5, total: 10 }
      }).status
    ).toEqual({ state: "downloading", version: "0.2.0", done: 5, total: 10 });
    expect(
      readAppUpdateReport({ current: "0.1.0", status: { state: "ready", version: "0.2.0" } }).status
    ).toEqual({ state: "ready", version: "0.2.0", notes: null });
    expect(
      readAppUpdateReport({ current: "0.1.0", status: { state: "failed", message: "offline" } })
        .status
    ).toEqual({ state: "failed", message: "offline" });
  });

  it("reads the notes of a ready update and drops anything that is not text", () => {
    const ready = (notes: unknown) =>
      readAppUpdateReport({ current: "0.1.0", status: { state: "ready", version: "0.2.0", notes } })
        .status;
    expect(ready("## Fixed\n\n- A thing")).toEqual({
      state: "ready",
      version: "0.2.0",
      notes: "## Fixed\n\n- A thing"
    });
    for (const bad of [null, "  \n", 4, { text: "x" }]) {
      expect(ready(bad)).toEqual({ state: "ready", version: "0.2.0", notes: null });
    }
  });

  it("treats anything unexpected as unsupported", () => {
    for (const value of [null, "ready", { status: { state: "exploded" } }, { current: 1 }]) {
      expect(readAppUpdateReport(value).status).toEqual({ state: "unsupported" });
    }
  });
});
