import { describe, expect, it } from "vitest";

import { DISPLAY_LOCALES } from "../presentation/display-locale.js";
import type { AgentTrigger } from "../sub-agent/agent-definition-fields.js";
import { describeTrigger, previewTrigger } from "./trigger-summary.js";

const NOW = new Date(2026, 10, 7, 12, 0, 0);
const cron = (expr: string): AgentTrigger => ({ kind: "schedule", every: "cron", cron: expr });
const say = (trigger: AgentTrigger, locale = "en") => describeTrigger(trigger, locale, NOW);

describe("describeTrigger", () => {
  it("words the simple schedules", () => {
    expect(say({ kind: "schedule", every: "weekday", at: "07:00" })).toBe("Weekdays at 07:00");
    expect(say({ kind: "schedule", every: "day", at: "09:30" })).toBe("Every day at 09:30");
    expect(say({ kind: "schedule", every: "hour", at: "00:00" })).toBe("Every hour");
    expect(say({ kind: "schedule", every: "hour", at: "00:00", hours: 2 })).toBe("Every 2 hours");
    expect(say({ kind: "schedule", every: "week", at: "16:00", days: ["mon", "fri"] })).toBe(
      "Every Monday and Friday at 16:00"
    );
    expect(say({ kind: "schedule", every: "once", at: "2026-11-03T09:00" })).toBe(
      "Once on 3 Nov at 09:00"
    );
  });

  it("does not call a stepped day field a plain schedule", () => {
    expect(say(cron("0 9 */2 * *"))).toBe("Custom schedule: 0 9 */2 * *");
    expect(say(cron("0 9 * * */2"))).toBe("Every Sunday, Tuesday, Thursday and Saturday at 09:00");
  });

  it("words a late day of the month as skipping the months without it", () => {
    expect(say(cron("0 9 31 * *"))).toBe("On the 31st of every month that has one, at 09:00");
    expect(say(cron("0 9 28 * *"))).toBe("On the 28th of every month at 09:00");
    expect(say(cron("0 9 30 * *"), "de")).toContain("Monats, der diesen Tag hat");
  });

  it("words an hourly series that restarts each day", () => {
    expect(say({ kind: "schedule", every: "hour", at: "08:00", hours: 5 })).toBe(
      "Every 5 hours from 08:00, starting over each day"
    );
    expect(say({ kind: "schedule", every: "hour", at: "08:00", hours: 6 })).toBe("Every 6 hours");
  });

  it("puts the year on a once date in another year", () => {
    expect(say({ kind: "schedule", every: "once", at: "2027-01-05T09:00" })).toContain("2027");
  });

  it("reads cron expressions by their parsed shape", () => {
    expect(say(cron("0 7 * * 1-5"))).toBe("Weekdays at 07:00");
    expect(say(cron("30 8 * * *"))).toBe("Every day at 08:30");
    expect(say(cron("0 9 1 * *"))).toBe("On the 1st of every month at 09:00");
    expect(say(cron("0 9 22 * *"))).toBe("On the 22nd of every month at 09:00");
    expect(say(cron("0 */2 * * *"))).toBe("Every 2 hours");
    expect(say(cron("0 * * * *"))).toBe("Every hour");
    expect(say(cron("*/15 * * * *"))).toBe("Every 15 minutes");
    expect(say(cron("0 18 * * 1,3"))).toBe("Every Monday and Wednesday at 18:00");
    expect(say(cron("0 18 * * 7"))).toBe("Every Sunday at 18:00");
  });

  it("falls back to a custom schedule for what no phrase fits", () => {
    expect(say(cron("5 4 * 6 *"))).toBe("Custom schedule: 5 4 * 6 *");
    expect(say(cron("0 9 1 * 1"))).toBe("Custom schedule: 0 9 1 * 1");
    expect(say(cron("0,30 9-17 * * *"))).toBe("Custom schedule: 0,30 9-17 * * *");
  });

  it("words folder triggers by the folder's name", () => {
    expect(say({ kind: "folder", path: "~/Downloads", pattern: "*.pdf" })).toBe(
      "New *.pdf in Downloads"
    );
    expect(say({ kind: "folder", path: "/data/inbox/" })).toBe("New files in inbox");
    expect(say({ kind: "folder", path: "/data/inbox", recursive: true })).toBe(
      "New files in inbox (including subfolders)"
    );
  });

  it("is written in every catalog language and falls back to English for an unknown one", () => {
    const triggers: AgentTrigger[] = [
      { kind: "schedule", every: "weekday", at: "07:00" },
      { kind: "schedule", every: "week", at: "16:00", days: ["mon", "fri"] },
      { kind: "schedule", every: "once", at: "2026-11-03T09:00" },
      { kind: "schedule", every: "hour", at: "00:00", hours: 2 },
      cron("0 9 1 * *"),
      cron("5 4 * 6 *"),
      cron("*/15 * * * *"),
      { kind: "folder", path: "~/Downloads", pattern: "*.pdf", recursive: true }
    ];
    for (const trigger of triggers) {
      const english = say(trigger);
      for (const locale of DISPLAY_LOCALES.filter((l) => l !== "en")) {
        const text = say(trigger, locale);
        expect(text, `${locale}: ${english}`).not.toBe(english);
        expect(text).not.toMatch(/[{}]/);
      }
      expect(say(trigger, "xx")).toBe(english);
    }
    expect(say({ kind: "schedule", every: "weekday", at: "07:00" }, "de")).toBe(
      "Werktags um 07:00"
    );
  });
});

describe("previewTrigger", () => {
  it("validates, words and lists the next runs of a schedule", () => {
    const out = previewTrigger(
      { kind: "schedule", every: "day", at: "08:00" },
      { count: 3, now: NOW }
    );
    expect(out).toMatchObject({ valid: true, summary: "Every day at 08:00" });
    expect(out.next).toHaveLength(3);
    const times = out.next.map((iso) => new Date(iso).getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(new Date(times[0]!).getTime()).toBeGreaterThan(NOW.getTime());
    expect(new Date(times[1]!).getTime() - new Date(times[0]!).getTime()).toBeGreaterThan(0);
  });

  it("lists cron occurrences and caps the count", () => {
    const out = previewTrigger(
      { kind: "schedule", every: "cron", cron: "0 7 * * 1-5" },
      {
        count: 99,
        now: NOW
      }
    );
    expect(out.valid).toBe(true);
    expect(out.next).toHaveLength(10);
    for (const iso of out.next) {
      const day = new Date(iso).getDay();
      expect(day >= 1 && day <= 5).toBe(true);
    }
  });

  it("reports why a trigger is invalid, with no summary and no runs", () => {
    for (const bad of [
      { kind: "schedule", every: "cron", cron: "61 * * * *" },
      { kind: "schedule", every: "cron", cron: "* * *" },
      { kind: "schedule", every: "fortnight" },
      { kind: "folder" },
      { kind: "email" },
      "nope"
    ]) {
      const out = previewTrigger(bad);
      expect(out.valid).toBe(false);
      expect(out.error).toBeTruthy();
      expect(out).toMatchObject({ summary: "", next: [] });
    }
  });

  it("previews a folder trigger without next runs", () => {
    expect(
      previewTrigger({ kind: "folder", path: "~/Downloads", pattern: "*.pdf" }, { locale: "de" })
    ).toEqual({
      valid: true,
      summary: "Neue *.pdf in Downloads",
      next: []
    });
  });

  it("lists a once trigger a single time, and none once it has passed", () => {
    const future = previewTrigger(
      { kind: "schedule", every: "once", at: "2026-12-24T18:00" },
      { now: NOW }
    );
    expect(future.next).toHaveLength(1);
    const past = previewTrigger(
      { kind: "schedule", every: "once", at: "2025-01-01T09:00" },
      { now: NOW }
    );
    expect(past).toMatchObject({ valid: false, error: "in_past", next: [] });
  });
});
