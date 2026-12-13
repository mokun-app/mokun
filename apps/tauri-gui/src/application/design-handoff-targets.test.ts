import { describe, expect, it } from "vitest";

import { designHandoffTargets } from "./design-handoff-targets.js";

describe("designHandoffTargets", () => {
  const recents = [
    { id: "a", name: "api", displayPath: "/Users/me/api", lastOpened: 5 },
    {
      id: "b",
      name: "web",
      displayPath: "/Users/me/web",
      lastOpened: 9,
      instructionFile: "AGENTS.md"
    },
    { id: "c", name: "tools", displayPath: "/opt/tools", lastOpened: 7 },
    { id: "d", name: "landing", displayPath: "/data/Chat Projects/landing", lastOpened: 10 }
  ];

  it("puts the open code project first, then the most recent", () => {
    const rows = designHandoffTargets(recents, {
      currentLeaseId: "a",
      chatProjectRoots: [],
      homeDir: "/Users/me"
    });
    expect(rows.map((row) => [row.recentId, row.current])).toEqual([
      ["a", true],
      ["d", false],
      ["b", false],
      ["c", false]
    ]);
    expect(rows.find((row) => row.recentId === "b")).toMatchObject({
      path: "~/web",
      instructionFile: "AGENTS.md"
    });
    expect(rows.find((row) => row.recentId === "c")?.path).toBe("/opt/tools");
  });

  it("leaves out folders chat projects serve", () => {
    const rows = designHandoffTargets(recents, {
      chatProjectRoots: ["/data/Chat Projects", undefined],
      homeDir: null
    });
    expect(rows.map((row) => row.recentId)).toEqual(["b", "c", "a"]);
    expect(rows.every((row) => !row.current)).toBe(true);
  });
});
