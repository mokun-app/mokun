import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { uiText } from "../../i18n/ui-text.js";
import {
  pickStartGreeting,
  pickWelcomeGreeting,
  welcomeGreetingPool
} from "./welcome-greetings.js";

const d = (hour: number, day: number): Date => new Date(2026, 0, day, hour, 0);

describe("welcome greetings", () => {
  it("pools are non-empty at every hour of the week", () => {
    for (let hour = 0; hour < 24; hour++) {
      for (let day = 0; day < 7; day++) {
        expect(welcomeGreetingPool(d(hour, day + 5)).length).toBeGreaterThan(0);
      }
    }
  });

  it("adds weekday pools on Monday", () => {
    const pool = welcomeGreetingPool(new Date(2026, 0, 5, 10, 0)); // Monday
    expect(pool).toContain("Monday! Fresh slate, fresh energy.");
    expect(pool).toContain("Good morning! What shall we build today?");
  });

  it("adds the Friday pool on Friday", () => {
    const pool = welcomeGreetingPool(new Date(2026, 0, 9, 10, 0));
    expect(pool).toContain("TGIF — one last push before rest.");
  });

  it("uses the deep-night pool after midnight", () => {
    const pool = welcomeGreetingPool(new Date(2026, 0, 7, 2, 0));
    expect(pool).toContain("Deep in the night? Legends are built at this hour.");
    expect(pool).not.toContain("Good morning! What shall we build today?");
  });

  it("always returns a non-empty greeting", () => {
    const greeting = pickWelcomeGreeting(new Date(2026, 0, 7, 14, 0));
    expect(greeting.length).toBeGreaterThan(0);
  });

  it("draws only from the weekday and time-of-day pools", () => {
    const wednesdayNoon = welcomeGreetingPool(new Date(2026, 0, 7, 12, 0));
    expect(wednesdayNoon).toHaveLength(13);
    expect(wednesdayNoon).not.toContain("What are we building today?");
  });
});

// `contracts/welcome-greetings.json` is the cross-client table of coder-only lines.
const contract = JSON.parse(
  readFileSync(new URL("../../../../../contracts/welcome-greetings.json", import.meta.url), "utf8")
) as { codeOnly: Record<string, number[]> };

const WEEKDAY_OF: Record<string, number> = { sunday: 0, monday: 1, friday: 5, saturday: 6 };

type PoolName =
  | "earlyMorning"
  | "morning"
  | "midday"
  | "afternoon"
  | "evening"
  | "lateNight"
  | "deepNight"
  | "monday"
  | "friday"
  | "saturday"
  | "sunday";

function poolLines(name: string): string[] {
  return Object.values(uiText(`welcome.greetings.${name as PoolName}`, { returnObjects: true }));
}

describe("contracts/welcome-greetings.json", () => {
  it("lists only lines that exist in their pool", () => {
    for (const [name, indices] of Object.entries(contract.codeOnly)) {
      const size = poolLines(name).length;
      expect(size).toBeGreaterThan(0);
      for (const index of indices) {
        expect(index).toBeGreaterThanOrEqual(1);
        expect(index).toBeLessThanOrEqual(size);
      }
    }
  });

  it("keeps every listed line out of a Chat pick and keeps at least one line per moment", () => {
    const listed = new Set(
      Object.entries(contract.codeOnly).flatMap(([name, indices]) =>
        indices.map((index) => poolLines(name)[index - 1])
      )
    );
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        // 2026-01-04 is a Sunday.
        const moment = new Date(2026, 0, 4 + day, hour, 0);
        const chat = welcomeGreetingPool(moment, "chat");
        expect(chat.length).toBeGreaterThan(0);
        for (const line of chat) expect(listed.has(line)).toBe(false);
        expect(pickWelcomeGreeting(moment, "chat")).toSatisfy((line: string) => !listed.has(line));
        // The code surface keeps every line, listed or not.
        expect(welcomeGreetingPool(moment, "code").length).toBeGreaterThan(chat.length);
      }
    }
  });

  it("keeps coder and nerd lines out of chat picks", () => {
    const fridayMorning = new Date(2026, 0, 9, 10, 0);
    const saturdayEvening = new Date(2026, 0, 10, 19, 0);
    const chatFriday = welcomeGreetingPool(fridayMorning, "chat");
    const chatSaturday = welcomeGreetingPool(saturdayEvening, "chat");
    expect(chatFriday).not.toContain("Friday mode: ship fast, break nothing.");
    expect(chatFriday).not.toContain("TGIF — one last push before rest.");
    expect(chatSaturday).not.toContain("Evening session unlocked.");
    expect(chatSaturday).not.toContain("Weekend warrior mode engaged.");
  });

  it("names only pools the clients know", () => {
    const known = [
      "earlyMorning",
      "morning",
      "midday",
      "afternoon",
      "evening",
      "lateNight",
      "deepNight",
      ...Object.keys(WEEKDAY_OF)
    ].sort();
    expect(Object.keys(contract.codeOnly).sort()).toEqual(known);
  });
});

describe("pickStartGreeting", () => {
  it("greets a stored name by time of day and falls back to the pool without one", () => {
    expect(pickStartGreeting(" Mira ", new Date(2026, 0, 14, 9))).toBe("Good morning, Mira.");
    expect(pickStartGreeting("Mira", new Date(2026, 0, 14, 14))).toBe("Good afternoon, Mira.");
    expect(pickStartGreeting("Mira", new Date(2026, 0, 14, 19))).toBe("Good evening, Mira.");
    expect(pickStartGreeting("Mira", new Date(2026, 0, 14, 2))).toBe("Working late, Mira?");
    expect(welcomeGreetingPool(new Date(2026, 0, 14, 9))).toContain(
      pickStartGreeting("", new Date(2026, 0, 14, 9))
    );
  });
});

describe("greeting pools", () => {
  it("name no clock time in any hour's pool", () => {
    const clock = /\b\d{1,2}\s?(AM|PM|a\.m\.|p\.m\.)/i;
    for (let hour = 0; hour < 24; hour++) {
      for (const line of welcomeGreetingPool(d(hour, 5))) {
        expect(line, `hour ${hour} draws a line that names a time`).not.toMatch(clock);
      }
    }
  });
});
