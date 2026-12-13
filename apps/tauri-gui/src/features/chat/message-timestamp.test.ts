import { describe, expect, it } from "vitest";
import {
  durationString,
  elapsedLabel,
  formatAssistantFooterTimestamp,
  formatMessageTimestamp
} from "./message-timestamp.js";

const NOW = new Date(2026, 8, 11, 15, 30); // Sep 11 2026, local

describe("formatMessageTimestamp", () => {
  it("renders the clock alone for today, in the locale's hour cycle", () => {
    const morning = new Date(2026, 8, 11, 9, 5).getTime();
    expect(formatMessageTimestamp(morning, NOW, "de-DE")).toBe("09:05");
    expect(formatMessageTimestamp(new Date(2026, 8, 11, 23, 41).getTime(), NOW, "de-DE")).toBe(
      "23:41"
    );
    expect(formatMessageTimestamp(morning, NOW, "en-US")).toMatch(/^9:05\s?AM$/u);
  });

  it("renders the locale's short date and clock for older messages", () => {
    const older = new Date(2026, 7, 30, 7, 3).getTime();
    expect(formatMessageTimestamp(older, NOW, "de-DE")).toBe("30.08.26, 07:03");
    expect(formatMessageTimestamp(older, NOW, "en-US")).toMatch(/^8\/30\/26, 7:03\s?AM$/u);
    expect(formatMessageTimestamp(older, NOW, "ja")).toMatch(/^2026\/08\/30 7:03$/u);
  });

  it("accepts seconds epochs", () => {
    expect(
      formatMessageTimestamp(new Date(2026, 8, 11, 10, 0).getTime() / 1000, NOW, "de-DE")
    ).toBe("10:00");
  });

  it("renders an empty string for invalid input", () => {
    expect(formatMessageTimestamp(Number.NaN, NOW)).toBe("");
  });
});

describe("durationString", () => {
  it("formats seconds and minute spans", () => {
    expect(durationString(1_700_000_000, 1_700_000_015)).toBe("15s");
    expect(durationString(1_700_000_000, 1_700_000_125)).toBe("2m 5s");
    expect(durationString(1_700_000_000, 1_700_000_300)).toBe("5m");
    expect(durationString(1_700_000_000, 1_700_003_900)).toBe("1h 5m");
  });

  it("speaks the locale's own units", () => {
    expect(elapsedLabel(93, "de")).toMatch(/^1\s?Min\.?\s+33\s?Sek\.?$/);
  });

  it("accepts millisecond epochs", () => {
    expect(durationString(1_700_000_000_000, 1_700_000_003_000)).toBe("3s");
  });

  it("omits sub-second durations", () => {
    expect(durationString(1_700_000_000, 1_700_000_001)).toBeNull();
  });
});

describe("formatAssistantFooterTimestamp", () => {
  it("appends duration when a preceding user turn exists", () => {
    const userAt = new Date(2026, 8, 11, 9, 0).getTime();
    const assistantAt = userAt + 15_000;
    expect(formatAssistantFooterTimestamp(assistantAt, userAt, NOW, "de-DE")).toBe(
      "09:00 · 15 Sek."
    );
  });

  it("falls back to the clock alone without a preceding user", () => {
    expect(
      formatAssistantFooterTimestamp(new Date(2026, 8, 11, 9, 5).getTime(), null, NOW, "de-DE")
    ).toBe("09:05");
  });
});
