import { describe, expect, it } from "vitest";
import {
  EMPTY_GRANT_SECTIONS,
  connectionGranted,
  grantUse,
  readEditedGrants,
  readGrantsDescription
} from "./agent-grant-sections.js";

describe("readGrantsDescription", () => {
  it("reads the sentence, the items and every section tolerantly", () => {
    const described = readGrantsDescription({
      success: true,
      summary: "S",
      items: [
        { rule: "Read", section: "files", family: "files_read", access: "read", label: "L" },
        { rule: "WebSearch", unused: true },
        {}
      ],
      sections: {
        connections: [
          {
            server: "mail",
            label: "Mail",
            connected: true,
            allTools: false,
            rules: ["mcp__mail__list"],
            unused: true,
            tools: [
              { name: "list", label: "List", allowed: true, hint: "reads" },
              { label: "no name" },
              { name: "wipe", hint: "destructive" },
              { name: "sync", allowed: true, hint: "dangerous" }
            ]
          },
          { label: "no server" },
          { server: "odd", allTools: true }
        ],
        folders: [
          { path: "/docs", label: "/docs", level: "delete", rules: ["Delete(//docs/**)"] },
          { path: "/x", level: "sideways" }
        ],
        web: { search: true, fetchDomains: ["a.org", 3], browserDomains: ["b.org"] },
        commands: [
          { command: "git status", pattern: true, rules: ["Bash(git status:*)"] },
          { command: "ls", rules: ["Bash(ls)"], unused: true },
          7
        ],
        other: ["Mystery(1)", { rule: "Odd(2)", label: "Odd", unused: true }]
      }
    });
    expect(described?.summary).toBe("S");
    expect(described?.items.map((item) => [item.rule, item.unused])).toEqual([
      ["Read", false],
      ["WebSearch", true]
    ]);
    const sections = described?.sections;
    expect(sections?.connections.map((c) => [c.server, c.allTools, c.unused])).toEqual([
      ["mail", false, true],
      ["odd", true, false]
    ]);
    // A hint is kept only when the server declared one of the two known claims.
    expect(sections?.connections[0]?.tools).toEqual([
      { name: "list", label: "List", allowed: true, hint: "reads" },
      { name: "wipe", label: "wipe", allowed: false, hint: "destructive" },
      { name: "sync", label: "sync", allowed: true }
    ]);
    expect(sections?.folders).toHaveLength(1);
    expect(sections?.web).toEqual({
      search: true,
      fetchDomains: ["a.org"],
      browserDomains: ["b.org"]
    });
    expect(sections?.commands).toEqual([
      { command: "git status", pattern: true, rules: ["Bash(git status:*)"], unused: false },
      { command: "ls", pattern: false, rules: ["Bash(ls)"], unused: true }
    ]);
    expect(sections?.other.map((o) => [o.rule, o.unused])).toEqual([
      ["Mystery(1)", false],
      ["Odd(2)", true]
    ]);
  });

  it("falls back to empty sections and fails on an unsuccessful answer", () => {
    expect(readGrantsDescription({ success: true, summary: "S" })?.sections).toEqual(
      EMPTY_GRANT_SECTIONS
    );
    expect(readGrantsDescription({ success: false })).toBeNull();
  });
});

describe("edits and use", () => {
  it("reads the edited grants", () => {
    expect(readEditedGrants({ success: true, grants: ["a", 1, "b"] })).toEqual(["a", "b"]);
    expect(readEditedGrants({ success: false, grants: ["a"] })).toBeNull();
    expect(readEditedGrants({ success: true })).toBeNull();
  });

  it("calls a rule new, never used, or used with the runtime's unused verdict", () => {
    const row = { rules: ["r"], unused: true };
    expect(grantUse(row, [], undefined)).toEqual({ kind: "new" });
    expect(grantUse(row, ["r"], undefined)).toEqual({ kind: "never" });
    expect(grantUse(row, ["r"], { r: 5 })).toEqual({ kind: "used", at: 5, unused: true });
    expect(grantUse({ ...row, unused: false }, ["r"], { r: 5 })).toEqual({
      kind: "used",
      at: 5,
      unused: false
    });
  });
});

describe("connectionGranted", () => {
  const read = (entry: Record<string, unknown>) =>
    readGrantsDescription({
      success: true,
      sections: { connections: [{ server: "mail", ...entry }] }
    })?.sections.connections[0];

  it("is granted by the server-wide rule, by any rule or by an allowed tool, never by a listed tool alone", () => {
    expect(connectionGranted(read({ tools: [{ name: "a" }] })!)).toBe(false);
    expect(connectionGranted(read({ allTools: true })!)).toBe(true);
    expect(connectionGranted(read({ rules: ["mcp__mail__a"] })!)).toBe(true);
    expect(connectionGranted(read({ tools: [{ name: "a", allowed: true }] })!)).toBe(true);
  });

  it("keeps a granted tool the server no longer lists, without a hint", () => {
    const view = read({ rules: ["mcp__mail__gone"], tools: [{ name: "gone", allowed: true }] });
    expect(view?.tools).toEqual([{ name: "gone", label: "gone", allowed: true }]);
  });
});
