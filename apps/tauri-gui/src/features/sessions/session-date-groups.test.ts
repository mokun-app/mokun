import { describe, expect, it } from "vitest";
import type { SessionSummary } from "../../application/session-store.js";
import { groupSessionsByDate } from "./session-date-groups.js";

// Local wall-clock times: the grouping reads local calendar days.
const NOW = new Date(2026, 4, 14, 15, 30);
const at = (day: number, hour = 12): number => new Date(2026, 4, day, hour).getTime();
const chat = (
  id: string,
  updatedAt: number,
  extra: Partial<SessionSummary> = {}
): SessionSummary => ({
  id,
  title: id,
  updatedAt,
  ...extra
});
const ids = (groups: ReturnType<typeof groupSessionsByDate>) =>
  groups.map((group) => [group.id, group.sessions.map((session) => session.id)]);

describe("groupSessionsByDate", () => {
  it("splits at local midnight and keeps the given order inside a group", () => {
    const groups = groupSessionsByDate(
      [
        chat("late", at(14, 23)),
        chat("early", at(14, 0)),
        chat("yday", at(13, 23)),
        chat("yday-start", at(13, 0)),
        chat("d2", at(12, 23)),
        chat("d7", at(7, 0)),
        chat("d8", at(6, 23)),
        chat("old", at(1))
      ],
      NOW
    );
    expect(ids(groups)).toEqual([
      ["today", ["late", "early"]],
      ["yesterday", ["yday", "yday-start"]],
      ["previous7", ["d2", "d7"]],
      ["older", ["d8", "old"]]
    ]);
  });

  it("puts pinned chats first whatever their date and omits empty groups", () => {
    const groups = groupSessionsByDate(
      [chat("pin-old", at(1), { pinnedAt: 3 }), chat("pin-new", at(14), { pinnedAt: 4 })],
      NOW
    );
    expect(ids(groups)).toEqual([["pinned", ["pin-old", "pin-new"]]]);
    expect(groupSessionsByDate([], NOW)).toEqual([]);
  });

  it("treats a missing date as older and a future one as today", () => {
    const groups = groupSessionsByDate(
      [chat("future", at(20)), chat("none", 0), chat("nan", Number.NaN)],
      NOW
    );
    expect(ids(groups)).toEqual([
      ["today", ["future"]],
      ["older", ["none", "nan"]]
    ]);
  });

  it("follows the calendar across a month boundary", () => {
    const first = new Date(2026, 5, 2, 9);
    const groups = groupSessionsByDate(
      [
        chat("a", new Date(2026, 4, 31, 20).getTime()),
        chat("b", new Date(2026, 4, 26, 20).getTime())
      ],
      first
    );
    expect(ids(groups)).toEqual([["previous7", ["a", "b"]]]);
  });
});
