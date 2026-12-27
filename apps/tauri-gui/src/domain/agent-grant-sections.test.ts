import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  EMPTY_GRANT_SECTIONS,
  connectionGranted,
  diffCounts,
  grantRowCount,
  grantUse,
  readEditedGrants,
  readGrantsDescription
} from "./agent-grant-sections.js";

const vector = JSON.parse(
  readFileSync(new URL("../../../../contracts/agent-grant-diff.json", import.meta.url), "utf8")
) as { description: Record<string, unknown> };

const row = (rowId: string, extra: Record<string, unknown> = {}) => ({
  rowId,
  rules: [rowId],
  unused: false,
  restore: { kind: "addRules", rules: [rowId] },
  ...extra
});

describe("readGrantsDescription", () => {
  it("reads the runtime's shared vector: rows, ids, restores and the diff", () => {
    const described = readGrantsDescription({ success: true, ...vector.description })!;
    const { sections } = described;
    const diff = described.diff!;
    expect(sections.folders.map((folder) => [folder.rowId, folder.level])).toEqual([
      ["folder:/Users/alice/In", "readWrite"]
    ]);
    expect(grantRowCount(sections)).toBe(3);
    expect(diffCounts(diff)).toEqual({ added: 1, changed: 1, removed: 7 });
    expect(diff.removed.web.sites.map((site) => [site.mode, site.host])).toEqual([
      ["fetch", undefined],
      ["browser", "example.org"]
    ]);
    // Handed back exactly as the runtime sent it.
    const sent = vector.description.diff as { removed: { commands: Array<{ restore: unknown }> } };
    expect(diff.removed.commands[0]?.restore).toEqual(sent.removed.commands[0]?.restore);
  });

  it("drops a malformed entry, never the list", () => {
    const described = readGrantsDescription({
      success: true,
      summary: "S",
      items: [{ rule: "Read" }, { rule: "WebSearch", unused: true }, {}],
      sections: {
        connections: [
          row("connection:mail", {
            server: "mail",
            tools: [
              { name: "list", allowed: true, hint: "reads" },
              { label: "no name" },
              { name: "sync", hint: "dangerous" }
            ]
          }),
          { server: "no id" }
        ],
        folders: [
          row("folder:/x", { path: "/x", level: "sideways" }),
          row("folder:/y", { path: "/y", level: "read", restore: {} })
        ],
        web: { sites: [row("odd", { mode: "sideways" })] },
        commands: [row("command:ls", { command: "ls", pattern: true }), 7],
        other: [row("other:Odd(2)", { rule: "Odd(2)" })]
      }
    });
    expect(described?.items.map((item) => [item.rule, item.unused])).toEqual([
      ["Read", false],
      ["WebSearch", true]
    ]);
    const sections = described?.sections;
    // A hint is kept only when the server declared one of the two known claims.
    expect(sections?.connections.map((entry) => entry.tools)).toEqual([
      [
        { name: "list", label: "list", allowed: true, hint: "reads" },
        { name: "sync", label: "sync", allowed: false }
      ]
    ]);
    expect(sections?.folders).toEqual([]);
    expect(sections?.web).toEqual({ sites: [] });
    expect(sections?.commands.map((entry) => [entry.command, entry.pattern])).toEqual([
      ["ls", true]
    ]);
    expect(sections?.other.map((entry) => entry.label)).toEqual(["Odd(2)"]);
    expect(described?.diff).toBeUndefined();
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
      sections: {
        connections: [
          { server: "mail", rowId: "connection:mail", restore: { kind: "addRules" }, ...entry }
        ]
      }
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
