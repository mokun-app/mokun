import { describe, expect, it } from "vitest";
import {
  initialForm,
  localDateText,
  needsRuntimeCheck,
  triggerFromForm
} from "./agent-trigger-form.js";

const NOW = new Date(2026, 10, 7, 12, 0, 0);

describe("once form", () => {
  it("builds a local date-time and starts on today", () => {
    const form = initialForm(null, "once", NOW);
    expect(form.date).toBe("2026-11-07");
    expect(triggerFromForm({ ...form, date: "2026-11-08", at: "09:30" })).toEqual({
      kind: "schedule",
      every: "once",
      at: "2026-11-08T09:30"
    });
  });

  it("is incomplete for a date that is not a date; a time already past is the runtime's call", () => {
    const form = initialForm(null, "once", NOW);
    expect(triggerFromForm({ ...form, date: "" })).toBeNull();
    const past = { ...form, date: "2026-11-07", at: "11:59" };
    expect(triggerFromForm(past)).toEqual({
      kind: "schedule",
      every: "once",
      at: "2026-11-07T11:59"
    });
    expect(needsRuntimeCheck("once")).toBe(true);
    expect(needsRuntimeCheck("schedule")).toBe(false);
  });

  it("reopens an existing one-time trigger", () => {
    const form = initialForm(
      { kind: "schedule", every: "once", at: "2026-12-24T18:15" },
      "schedule",
      NOW
    );
    expect(form).toMatchObject({ kind: "once", date: "2026-12-24", at: "18:15" });
  });
});

describe("cron form", () => {
  it("sends the expression as typed (trimmed); the runtime reads it", () => {
    const form = initialForm(null, "cron", NOW);
    expect(triggerFromForm(form)).toBeNull();
    expect(triggerFromForm({ ...form, cron: " 0  9 * * 1-5 " })).toEqual({
      kind: "schedule",
      every: "cron",
      at: "",
      cron: "0  9 * * 1-5"
    });
    expect(triggerFromForm({ ...form, cron: "0 25 * * *" })).toMatchObject({ cron: "0 25 * * *" });
    expect(needsRuntimeCheck("cron")).toBe(true);
  });

  it("reopens an existing cron trigger", () => {
    const form = initialForm(
      { kind: "schedule", every: "cron", at: "", cron: "0 9 1 * *" },
      "schedule",
      NOW
    );
    expect(form).toMatchObject({ kind: "cron", cron: "0 9 1 * *" });
  });
});

describe("localDateText", () => {
  it("pads month and day", () => {
    expect(localDateText(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
});
