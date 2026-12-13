/**
 * Time-based welcome greetings — twin of `WelcomeGreetings`
 * (`WelcomeViewSupport.swift`): the weekday pool and the time-of-day pool,
 * one random pick. A Chat-surface pick skips the lines that speak a coder's
 * language (`CODE_ONLY`, the table in `contracts/welcome-greetings.json`); so does
 * a start page until the person has opened a Code folder (`greetingSurfaceFor`).
 * Pure logic, tested.
 */

import { uiText } from "../../i18n/ui-text.js";

type Hour = number;

type GreetingPool =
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

/** Where the greeting stands: the Chat surface draws no code-only line, the Code surface draws all. */
export type GreetingSurface = "chat" | "code";

/** The surface a start page greets as: Code's own lines only once the person has opened a Code folder. */
export function greetingSurfaceFor(usedCode: boolean): GreetingSurface {
  return usedCode ? "code" : "chat";
}

/** 1-based pool positions of the lines only a coder wants to hear. */
const CODE_ONLY: Readonly<Partial<Record<GreetingPool, readonly number[]>>> = {
  earlyMorning: [1, 9, 10],
  morning: [4, 5, 7],
  midday: [2],
  afternoon: [3, 4, 8],
  evening: [4, 9, 10],
  lateNight: [2, 8, 9],
  deepNight: [2, 4, 5],
  monday: [6],
  friday: [1, 3, 5],
  saturday: [1, 6],
  sunday: [4, 7]
};

/** One pool in the launch's UI language (`welcome.greetings.<pool>` in the catalog). */
function pool(name: GreetingPool, surface: GreetingSurface): string[] {
  const lines: string[] = Object.values(
    uiText(`welcome.greetings.${name}`, { returnObjects: true })
  );
  const skipped = surface === "chat" ? (CODE_ONLY[name] ?? []) : [];
  return lines.filter((_, index) => !skipped.includes(index + 1));
}

function timeOfDayName(hour: Hour): GreetingPool {
  if (hour >= 5 && hour <= 8) return "earlyMorning";
  if (hour >= 9 && hour <= 11) return "morning";
  if (hour >= 12 && hour <= 14) return "midday";
  if (hour >= 15 && hour <= 17) return "afternoon";
  if (hour >= 18 && hour <= 20) return "evening";
  if (hour >= 21 && hour <= 23) return "lateNight";
  return "deepNight";
}

const WEEKDAY_POOLS: Readonly<Partial<Record<number, GreetingPool>>> = {
  0: "sunday",
  1: "monday",
  5: "friday",
  6: "saturday"
};

export function welcomeGreetingPool(
  now: Date = new Date(),
  surface: GreetingSurface = "code"
): string[] {
  const weekday = WEEKDAY_POOLS[now.getDay()];
  return [
    ...(weekday ? pool(weekday, surface) : []),
    ...pool(timeOfDayName(now.getHours()), surface)
  ];
}

/** One random line for the moment; the time-of-day pool's first line stands in for an empty draw. */
export function pickWelcomeGreeting(
  now: Date = new Date(),
  surface: GreetingSurface = "code"
): string {
  const candidates = welcomeGreetingPool(now, surface);
  return (
    candidates[Math.floor(Math.random() * candidates.length)] ??
    pool(timeOfDayName(now.getHours()), "code")[0] ??
    ""
  );
}

type NamedGreeting = "morning" | "afternoon" | "evening" | "night";

function namedPart(hour: Hour): NamedGreeting {
  if (hour >= 5 && hour <= 11) return "morning";
  if (hour >= 12 && hour <= 17) return "afternoon";
  if (hour >= 18 && hour <= 22) return "evening";
  return "night";
}

/**
 * The line above a start composer: with a name the time of day greets that
 * name, without one the playful pool answers. The project's own name is the
 * page title and never part of it.
 */
export function pickStartGreeting(
  name: string,
  now: Date = new Date(),
  surface: GreetingSurface = "code"
): string {
  const who = name.trim();
  if (who === "") return pickWelcomeGreeting(now, surface);
  return uiText(`welcome.greetingNamed.${namedPart(now.getHours())}`, { name: who });
}
