// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { readChatMessage } from "../../domain/presentation.js";
import { readGitStrip } from "../../domain/git-strip.js";
import { findMatchMessageIds } from "../../domain/transcript-find.js";
import { MessageRows } from "./MessageRows.js";

const wire = {
  id: "m1",
  order: 1,
  role: "user",
  createdAt: 0,
  text: "News on pull request #42, which the user asked you to look after.",
  actions: ["edit"],
  pullRequestNews: {
    number: 42,
    url: "https://github.com/o/tiles/pull/42",
    items: [
      { kind: "check_failed", name: "unit", url: "https://github.com/o/tiles/runs/7" },
      { kind: "commented", author: "mira", text: "**Clamp** both ends", path: "zoom.ts", line: 8 },
      { kind: "commented", author: "mira", url: "javascript:alert(1)" },
      { kind: "unheard_of" }
    ]
  }
};

describe("pull request news", () => {
  it("decodes tolerantly", () => {
    expect(readChatMessage(wire)?.pullRequestNews?.items).toHaveLength(2);
    expect(readChatMessage({ ...wire, pullRequestNews: "x" })?.pullRequestNews).toBeUndefined();
    const strip = {
      root: "/repo",
      repoName: "tiles",
      care: { number: 42, fixChecks: true, stuckChecks: ["unit", 3] }
    };
    expect(readGitStrip(strip)?.care).toEqual({
      number: 42,
      fixChecks: true,
      answerComments: false,
      pushWithoutAsking: false,
      stuckChecks: ["unit"]
    });
    expect(readGitStrip({ ...strip, care: {} })?.care).toBeUndefined();
  });

  it("is found by what it shows, not by the request around it", () => {
    expect(findMatchMessageIds([wire], "clamp")).toEqual(["m1"]);
    expect(findMatchMessageIds([wire], "asked you")).toEqual([]);
  });

  it("draws quiet event lines without user actions", () => {
    const actions = {
      onCopy: vi.fn(),
      onRegenerate: vi.fn(),
      onEdit: vi.fn(),
      onRewind: vi.fn(),
      onFork: vi.fn()
    };
    render(<MessageRows mode="light" messages={[wire]} actions={actions} />);
    expect(screen.getByText("Check failed")).toBeTruthy();
    expect(screen.getByText("in #42")).toBeTruthy();
    expect(screen.getByText("mira commented on #42")).toBeTruthy();
    expect(screen.getByText("zoom.ts:8")).toBeTruthy();
    expect(screen.getByText("**Clamp** both ends")).toBeTruthy();
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://github.com/o/tiles/runs/7");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/asked you/)).toBeNull();
  });
});
