import { describe, expect, it } from "vitest";
import {
  findMatchMessageIds,
  FIND_EXPAND_MAX_PAGES,
  shouldExpandFindIntoOlderPages,
  stepMatchIndex
} from "./transcript-find.js";

const messages = [
  { id: "u1", order: 0, role: "user", text: "Deploy the app", createdAt: 0 },
  { id: "a1", order: 1, role: "assistant", text: "Sure, deploying now", createdAt: 0 },
  {
    id: "t1",
    order: 2,
    role: "tool",
    text: "deploy output here",
    createdAt: 0,
    toolName: "shell_start"
  },
  {
    id: "c1",
    order: 3,
    role: "assistant",
    text: "deploy hidden",
    createdAt: 0,
    audience: "control"
  }
];

describe("transcript-find", () => {
  it("matches visible user/assistant text case-insensitively", () => {
    expect(findMatchMessageIds(messages, "deploy")).toEqual(["u1", "a1"]);
    expect(findMatchMessageIds(messages, "DEPLOY")).toEqual(["u1", "a1"]);
    expect(findMatchMessageIds(messages, "deploying")).toEqual(["a1"]);
  });

  it("never matches tool/system/control rows and ignores empty queries", () => {
    expect(findMatchMessageIds(messages, "output")).toEqual([]);
    expect(findMatchMessageIds(messages, "")).toEqual([]);
    expect(findMatchMessageIds(messages, "   ")).toEqual([]);
  });

  it("steps the match index with wraparound", () => {
    expect(stepMatchIndex(0, 3, 1)).toBe(1);
    expect(stepMatchIndex(2, 3, 1)).toBe(0);
    expect(stepMatchIndex(0, 3, -1)).toBe(2);
    expect(stepMatchIndex(0, 0, 1)).toBe(0);
  });

  it("gates expand-into-older-pages like Swift", () => {
    expect(
      shouldExpandFindIntoOlderPages({
        findPresented: true,
        query: "needle",
        matchCount: 0,
        olderAvailable: true,
        pagesLoaded: 0
      })
    ).toBe(true);
    expect(
      shouldExpandFindIntoOlderPages({
        findPresented: true,
        query: "needle",
        matchCount: 1,
        olderAvailable: true,
        pagesLoaded: 0
      })
    ).toBe(false);
    expect(
      shouldExpandFindIntoOlderPages({
        findPresented: true,
        query: "  ",
        matchCount: 0,
        olderAvailable: true,
        pagesLoaded: 0
      })
    ).toBe(false);
    expect(
      shouldExpandFindIntoOlderPages({
        findPresented: true,
        query: "needle",
        matchCount: 0,
        olderAvailable: true,
        pagesLoaded: FIND_EXPAND_MAX_PAGES
      })
    ).toBe(false);
  });
});
