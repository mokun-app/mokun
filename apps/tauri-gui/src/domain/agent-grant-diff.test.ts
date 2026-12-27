import { describe, expect, it } from "vitest";
import {
  NO_GRANT_DIFF,
  diffCounts,
  diffGrantSections,
  rowId,
  rowSnapshots
} from "./agent-grant-diff.js";
import { EMPTY_GRANT_SECTIONS, type GrantSectionsView } from "./agent-grant-sections.js";

const mail = {
  server: "mail",
  label: "Mail",
  connected: true,
  allTools: false,
  tools: [
    { name: "mcp_mail_list", label: "List", allowed: true },
    { name: "mcp_mail_send", label: "Send", allowed: false }
  ],
  rules: ["mcp__mail__list"],
  unused: false
};
const mailOff = {
  ...mail,
  tools: mail.tools.map((tool) => ({ ...tool, allowed: false })),
  rules: []
};
const reports = {
  path: "/work/reports",
  label: "/work/reports",
  level: "read" as const,
  rules: ["Read(//work/reports/**)"],
  unused: false
};

function sections(patch: Partial<GrantSectionsView>): GrantSectionsView {
  return { ...EMPTY_GRANT_SECTIONS, ...patch };
}

describe("rowSnapshots", () => {
  it("lists one row per granted subject and none for a connection with nothing allowed", () => {
    const rows = rowSnapshots(
      sections({
        connections: [mail, { ...mailOff, server: "notes", label: "Notes" }],
        folders: [reports],
        web: { search: true, fetchDomains: ["a.org", "*"], browserDomains: ["a.org"] },
        commands: [
          { command: "git status", pattern: false, rules: ["Bash(git status)"], unused: false }
        ],
        other: [{ rule: "Odd(1)", label: "Odd", rules: ["Odd(1)"], unused: false }]
      })
    );
    expect(rows.map((row) => rowId(row.group, row.key))).toEqual([
      "connections:mail",
      "files:/work/reports",
      "web:search",
      "web:a.org",
      "web:*",
      "commands:git status",
      "other:Odd(1)"
    ]);
    expect(rows.find((row) => row.key === "a.org")?.level).toBe("fetch+browser");
  });

  it("restores a site through its web changes and a folder through its rules", () => {
    const rows = rowSnapshots(
      sections({
        folders: [reports],
        web: { search: false, fetchDomains: ["*"], browserDomains: ["a.org"] }
      })
    );
    expect(rows.find((row) => row.key === "/work/reports")?.restore).toEqual([
      { kind: "addRules", rules: ["Read(//work/reports/**)"] }
    ]);
    expect(rows.find((row) => row.key === "*")?.restore).toEqual([
      { kind: "domain", mode: "fetch", add: true }
    ]);
    expect(rows.find((row) => row.key === "a.org")?.restore).toEqual([
      { kind: "domain", mode: "browser", host: "a.org", add: true }
    ]);
  });
});

describe("diffGrantSections", () => {
  it("has nothing to mark for an agent that is not saved yet", () => {
    expect(diffGrantSections(null, sections({ folders: [reports] }))).toBe(NO_GRANT_DIFF);
  });

  it("sorts rows into added, changed and removed by subject, not by rules", () => {
    const saved = sections({ connections: [mail], folders: [reports] });
    const draft = sections({
      connections: [
        {
          ...mail,
          tools: mail.tools.map((tool) => ({ ...tool, allowed: true })),
          rules: ["mcp__mail__list", "mcp__mail__send"]
        }
      ],
      commands: [{ command: "ls", pattern: false, rules: ["Bash(ls)"], unused: false }]
    });
    const diff = diffGrantSections(saved, draft);
    expect([...diff.added]).toEqual(["commands:ls"]);
    expect([...diff.changed]).toEqual(["connections:mail"]);
    expect(diff.removed.map((row) => row.key)).toEqual(["/work/reports"]);
    expect(diffCounts(diff)).toEqual({ added: 1, removed: 1, changed: 1 });
  });

  it("reads a connection with nothing allowed as removed and the web search switch as one row", () => {
    const saved = sections({
      connections: [mail],
      web: { search: true, fetchDomains: [], browserDomains: [] }
    });
    const draft = sections({ connections: [mailOff] });
    const diff = diffGrantSections(saved, draft);
    expect(diff.removed.map((row) => rowId(row.group, row.key))).toEqual([
      "connections:mail",
      "web:search"
    ]);
    expect(diffCounts(diffGrantSections(saved, saved))).toEqual({
      added: 0,
      removed: 0,
      changed: 0
    });
  });

  it("sees a site gaining a browser mode as an edit", () => {
    const saved = sections({ web: { search: false, fetchDomains: ["a.org"], browserDomains: [] } });
    const draft = sections({
      web: { search: false, fetchDomains: ["a.org"], browserDomains: ["a.org"] }
    });
    expect([...diffGrantSections(saved, draft).changed]).toEqual(["web:a.org"]);
  });
});

describe("command rows", () => {
  const exact = {
    command: "rm *.tmp",
    pattern: false,
    rules: ["Bash(rm \\*.tmp)"],
    unused: false
  };

  it("marks a row that now covers more than the command, and restores its rules", () => {
    const broad = { ...exact, pattern: true, rules: [...exact.rules, "Bash(rm *.tmp)"] };
    const diff = diffGrantSections(
      sections({ commands: [exact] }),
      sections({ commands: [broad] })
    );
    expect([...diff.changed]).toEqual(["commands:rm *.tmp"]);
    expect(
      diffGrantSections(sections({ commands: [exact] }), sections({})).removed[0]?.restore
    ).toEqual([{ kind: "addRules", rules: exact.rules }]);
  });
});
