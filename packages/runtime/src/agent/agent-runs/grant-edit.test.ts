import { describe, expect, it } from "vitest";

import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { evaluatePermissionRules } from "../../permissions/permission-rules.js";
import type { PermissionCatalogServerWire } from "./permission-catalog.js";
import { localizeActionResult } from "../../ipc/localized-state.js";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import { AgentGrantRefusal } from "./grant-refusal.js";
import { classifyGrant, folderOfGlob } from "./grant-classify.js";
import { editAgentGrants, type AgentGrantChange } from "./grant-edit.js";
import { buildGrantSections, describeAgentGrantsForEditor } from "./grant-sections.js";

const tool = (name: string, hint?: "reads" | "destructive") => ({
  name: `mcp_notes_${name}`,
  label: name,
  ...(hint ? { hint } : {}),
  rule: `mcp__notes__${name}`
});
const catalog: PermissionCatalogServerWire[] = [
  {
    id: "notes",
    label: "Notes",
    connected: true,
    rule: "mcp__notes",
    tools: [tool("list", "reads"), tool("create"), tool("purge", "destructive")]
  }
];
const edit = (grants: string[], change: AgentGrantChange) =>
  editAgentGrants(grants, change, catalog);

describe("folder identity keeps its scope", () => {
  it("tells absolute, workspace-relative and home folders apart", () => {
    expect(folderOfGlob("//data/in/**")).toBe("/data/in");
    expect(folderOfGlob("/data/in/**")).toBe("data/in");
    expect(folderOfGlob("data/in/**")).toBe("data/in");
    expect(folderOfGlob("./data/in/**")).toBe("data/in");
    expect(folderOfGlob("~/data/in/**")).toBe("~/data/in");
    expect(folderOfGlob("//C:/data/in/**")).toBe("C:/data/in");
    expect(folderOfGlob("src/*/**")).toBeUndefined();
  });

  it("does not replace a workspace folder when the absolute folder of that name is set", () => {
    const grants = edit([], { kind: "folder", path: "data", level: "read" });
    const both = edit(grants, { kind: "folder", path: "/data", level: "readWrite" });
    expect(both).toEqual(["Read(data/**)", "Read(//data/**)", "Edit(//data/**)"]);
    expect(edit(both, { kind: "folder", path: "data", level: null })).toEqual([
      "Read(//data/**)",
      "Edit(//data/**)"
    ]);
  });

  it("escapes glob characters in every spelling and round-trips them", () => {
    for (const path of ["~/My [x]/in", "docs/a*b", "/Users/me/{a,b}/in"]) {
      const [rule] = edit([], { kind: "folder", path, level: "read" });
      const kind = classifyGrant(rule!);
      expect(kind).toMatchObject({ kind: "folder", path: path.replace(/^\//u, "/") });
      expect(edit([rule!], { kind: "folder", path, level: null })).toEqual([]);
    }
    expect(edit([], { kind: "folder", path: "~/My [x]", level: "read" })).toEqual([
      "Read(~/My [[]x[]]/**)"
    ]);
  });

  it("writes a Windows drive path in the grammar's // spelling", () => {
    expect(edit([], { kind: "folder", path: "D:\\Work\\In", level: "read" })).toEqual([
      "Read(//D:/Work/In/**)"
    ]);
  });
});

const allows = (grants: readonly string[], command: string): boolean => {
  const rules = grants.flatMap((grant) => parsePermissionRule(grant, "allow", "session") ?? []);
  const call = { toolName: "shell_exec", command };
  return evaluatePermissionRules(rules, call, "/work")?.decision === "allow";
};

describe("command rules", () => {
  const command = (text: string, add = true): AgentGrantChange => ({ kind: "command", text, add });
  const pattern = (text: string, add = true): AgentGrantChange => ({
    kind: "commandPattern",
    text,
    add
  });
  const rows = (grants: string[]) =>
    buildGrantSections(grants, { catalog }).commands.map(
      ({ rowId: _rowId, restore: _restore, ...row }) => row
    );

  it("allows exactly the typed command, a star included", () => {
    const grants = edit([], command("rm *.log"));
    expect(allows(grants, "rm *.log")).toBe(true);
    expect(allows(grants, "rm a.log")).toBe(false);
    expect(edit(grants, command("rm  *.log"))).toEqual(grants);
    expect(rows(grants)).toEqual([{ command: "rm *.log", rules: grants, unused: false }]);
    const item = describeAgentGrantsForEditor(grants, "en", { catalog }).items[0]!;
    expect(item.subject).toBe("rm *.log");
    expect(item.label).not.toContain("\\");
    expect(item.pattern).toBeUndefined();
    expect(edit(grants, command("rm *.log", false))).toEqual([]);
  });

  it("refuses what no single rule can grant", () => {
    for (const text of [
      "make build && make test",
      "make build\nmake test",
      "echo hi > out.txt",
      "echo $(whoami)",
      "bash -c 'ls'; ls"
    ]) {
      expect(() => edit([], command(text)), text).toThrow(/one plain command/);
    }
    expect(() => edit([], command("   "))).toThrow(/needs a command/);
  });

  it("writes a wildcard only through the pattern change, and marks its row", () => {
    const grants = edit([], pattern("rm *.log"));
    expect(grants).toEqual(["Bash(rm *.log)"]);
    expect(allows(grants, "rm a.log")).toBe(true);
    expect(rows(grants)).toEqual([
      { command: "rm *.log", pattern: true, rules: grants, unused: false }
    ]);
    expect(describeAgentGrantsForEditor(grants, "en", { catalog }).items[0]!.pattern).toBe(true);
    expect(edit(grants, pattern("rm *.log", false))).toEqual([]);
    const once = edit([], pattern("git :*"));
    expect(once).toEqual(["Bash(git:*)"]);
    expect(edit(once, pattern("git:*"))).toEqual(once);
    expect(() => edit([], pattern("*"))).toThrow(/not a command rule/);
  });

  it("removes a row with every rule behind it, broad ones saved earlier included", () => {
    const saved = ["Bash(rm *.log)", "Read(src/**)", "Bash(git:*)", "Bash(make && make test)"];
    expect(edit(saved, command("rm *.log", false))).toEqual(saved.slice(1));
    expect(edit(saved, command("git :*", false))).not.toContain("Bash(git:*)");
    expect(edit(saved, command("make && make test", false))).toEqual(saved.slice(0, 3));
    const both = edit(["Bash(rm *.log)"], command("rm *.log"));
    expect(both).toEqual(["Bash(rm *.log)", "Bash(rm \\*.log)"]);
    expect(rows(both)).toEqual([
      { command: "rm *.log", pattern: true, rules: both, unused: false }
    ]);
    expect(edit(both, command("rm *.log", false))).toEqual([]);
  });

  it("leaves the prefix row alone when the literal star row is removed", () => {
    const saved = ["Bash(ls \\*)", "Bash(ls:*)"];
    expect(edit(saved, command("ls *", false))).toEqual(["Bash(ls:*)"]);
  });
});

describe("website rules", () => {
  it("applies the draft guard", () => {
    for (const host of ["127.0.0.1", "10.0.0.5", "169.254.169.254", "intranet", "com", "[::1]"]) {
      expect(() => edit([], { kind: "domain", mode: "fetch", host, add: true })).toThrow();
    }
    expect(() => edit([], { kind: "domain", mode: "fetch", host: "localhost", add: true })).toThrow(
      /port/
    );
  });

  it("allows a loopback service by port and writes IDN hosts as punycode", () => {
    expect(
      edit([], { kind: "domain", mode: "browser", host: "localhost:5173", add: true })
    ).toEqual(["browser(domain:localhost:5173)"]);
    const [rule] = edit([], { kind: "domain", mode: "fetch", host: "München.de", add: true });
    expect(rule).toBe("WebFetch(domain:xn--mnchen-3ya.de)");
    expect(
      edit([rule!], { kind: "domain", mode: "fetch", host: "münchen.de", add: false })
    ).toEqual([]);
  });

  it("still removes a rule the guard would not let in", () => {
    expect(
      edit(["WebFetch(domain:10.0.0.5)"], {
        kind: "domain",
        mode: "fetch",
        host: "10.0.0.5",
        add: false
      })
    ).toEqual([]);
  });
});

describe("connections: individual tools or the server-wide rule", () => {
  const connection = (grants: string[]) => buildGrantSections(grants, { catalog }).connections[0]!;

  it("describes nothing, single tools, a granted tool the server no longer lists, and all tools", () => {
    expect(connection([])).toMatchObject({ allTools: false, rules: [] });
    expect(connection([]).tools.every((t) => !t.allowed)).toBe(true);
    const some = connection(["mcp__notes__create", "mcp__notes__removed_tool"]);
    expect(some.allTools).toBe(false);
    expect(some.tools.map((t) => [t.label, t.allowed])).toEqual([
      ["list", false],
      ["create", true],
      ["purge", false],
      ["Notes: Removed tool", true]
    ]);
    const wide = connection(["mcp__notes"]);
    expect(wide.allTools).toBe(true);
    expect(wide.tools.every((t) => t.allowed)).toBe(true);
  });

  it("shows the server's claim as information and never lets it change what is allowed", () => {
    const tools = connection(["mcp__notes__purge"]).tools;
    expect(tools.map((t) => [t.label, t.hint, t.allowed])).toEqual([
      ["list", "reads", false],
      ["create", undefined, false],
      ["purge", "destructive", true]
    ]);
    // The same grants with every hint removed describe the same allowed tools.
    const bare: PermissionCatalogServerWire[] = [
      {
        ...catalog[0]!,
        tools: catalog[0]!.tools.map(({ hint: _hint, ...rest }) => rest)
      }
    ];
    const without = buildGrantSections(["mcp__notes__purge"], { catalog: bare }).connections[0]!;
    expect(without.tools.map((t) => [t.name, t.allowed])).toEqual(
      tools.map((t) => [t.name, t.allowed])
    );
    expect(without.tools.some((t) => "hint" in t)).toBe(false);
  });

  it("edits per tool, in both directions, whatever the hint", () => {
    expect(edit([], { kind: "tool", server: "notes", tool: "purge", allowed: true })).toEqual([
      "mcp__notes__purge"
    ]);
    expect(
      edit(["mcp__notes__purge", "Read(src/**)"], {
        kind: "tool",
        server: "notes",
        tool: "mcp_notes_purge",
        allowed: false
      })
    ).toEqual(["Read(src/**)"]);
    // One tool out of the server-wide rule turns into the others, one by one.
    expect(
      edit(["mcp__notes"], {
        kind: "tool",
        server: "notes",
        tool: "mcp_notes_purge",
        allowed: false
      })
    ).toEqual(["mcp__notes__list", "mcp__notes__create"]);
  });

  it("sets and clears the server-wide rule and removes a whole connection", () => {
    expect(
      edit(["mcp__notes__list", "Read(src/**)"], { kind: "serverWide", server: "notes", on: true })
    ).toEqual(["Read(src/**)", "mcp__notes"]);
    expect(
      edit(["mcp__notes", "WebSearch"], { kind: "serverWide", server: "notes", on: false })
    ).toEqual(["WebSearch"]);
    expect(
      edit(["mcp__notes__list", "mcp__notes__create", "WebSearch"], {
        kind: "removeServer",
        server: "notes"
      })
    ).toEqual(["WebSearch"]);
  });

  it("answers with a sentence when the change names nothing that exists", () => {
    expect(() => edit([], { kind: "serverWide", server: "ghost", on: true })).toThrow(
      /not a connection/
    );
    expect(() => edit([], { kind: "removeServer", server: "ghost" })).toThrow(/not a connection/);
    expect(() => edit([], { kind: "tool", server: "ghost", tool: "x", allowed: true })).toThrow(
      /not a connection/
    );
    expect(() =>
      edit([], { kind: "tool", server: "notes", tool: "nothing_here", allowed: true })
    ).toThrow(/not a tool of "Notes"/);
    // A server only the grants name can still be taken away.
    expect(edit(["mcp__ghost__x"], { kind: "removeServer", server: "ghost" })).toEqual([]);
  });

  it("round-trips grants an agent holds from the time of the connection levels", () => {
    // Saved under "Read + create", "Delete" and "Everything": rules only, no level.
    const saved = [
      ["mcp__notes__list", "mcp__notes__create"],
      ["mcp__notes__list", "mcp__notes__create", "mcp__notes__purge"],
      ["mcp__notes"]
    ];
    for (const grants of saved) {
      const described = describeAgentGrantsForEditor(grants, "en", { catalog });
      expect(described.sections.connections[0]!.rules).toEqual(grants);
      expect(described.items.map((item) => item.rule)).toEqual(grants);
      const readBack = edit(grants, { kind: "addRules", rules: [] });
      expect(readBack).toEqual(grants);
      const connection = described.sections.connections[0]!;
      expect(connection.allTools).toBe(grants.includes("mcp__notes"));
      // Taking one tool away and giving it back lands on the same allowed set.
      if (!connection.allTools) {
        const away = edit(grants, {
          kind: "tool",
          server: "notes",
          tool: "create",
          allowed: false
        });
        expect(
          edit(away, { kind: "tool", server: "notes", tool: "create", allowed: true }).sort()
        ).toEqual([...grants].sort());
      }
    }
  });
});

describe("the rule for every website", () => {
  it("is the host `*` of its family, one chip beside the single sites", () => {
    expect(classifyGrant("WebFetch")).toEqual({ kind: "domain", mode: "fetch", host: "*" });
    expect(classifyGrant("browser")).toEqual({ kind: "domain", mode: "browser", host: "*" });
    const sections = buildGrantSections(["WebFetch", "WebFetch(domain:example.org)"], {
      catalog: []
    });
    expect(sections.web.sites).toEqual([
      expect.objectContaining({ rowId: "fetch:*", mode: "fetch", rules: ["WebFetch"] }),
      expect.objectContaining({ rowId: "fetch:example.org", host: "example.org" })
    ]);
    expect(sections.web.sites[0]).not.toHaveProperty("host");
    expect(sections.other).toEqual([]);
  });
});

describe("rule identity and folders", () => {
  it("removes a rule whatever its spelling", () => {
    expect(
      edit(["Bash(git:*)", "Read(~/a/**)"], { kind: "removeRule", rule: "Bash(git :*)" })
    ).toEqual(["Read(~/a/**)"]);
  });

  it("refuses a folder grant the folder triggers refuse", () => {
    expect(() => edit([], { kind: "folder", path: "~/Library", level: "read" })).toThrow(
      /off limits/
    );
    expect(() => edit([], { kind: "folder", path: "~/.ssh", level: "read" })).toThrow();
    expect(
      edit(["Read(~/Library/**)"], { kind: "folder", path: "~/Library", level: null })
    ).toEqual([]);
  });
});

describe("refusals are worded for the caller", () => {
  const refusalOf = (change: AgentGrantChange): AgentGrantRefusal => {
    try {
      edit([], change);
    } catch (error) {
      if (error instanceof AgentGrantRefusal) return error;
      throw error;
    }
    throw new Error("expected a refusal");
  };
  const chain: AgentGrantChange = { kind: "command", text: "make && make install", add: true };

  it("keeps a code and the base sentence", () => {
    expect(refusalOf(chain).code).toBe("command_not_plain");
    expect(refusalOf(chain).message).toContain('"make && make install" is not one plain command');
  });

  it("renders in every catalog language", () => {
    const changes: AgentGrantChange[] = [
      chain,
      { kind: "command", text: " ", add: true },
      { kind: "serverWide", server: "ghost", on: true },
      { kind: "tool", server: "notes", tool: "ghost", allowed: true },
      { kind: "folder", path: "/", level: "read" },
      { kind: "domain", mode: "fetch", host: "localhost", add: true },
      { kind: "addRules", rules: ["((("] }
    ];
    for (const change of changes) {
      const failure = refusalOf(change).failure();
      const seen = new Set<string>();
      for (const locale of DISPLAY_LOCALES) {
        const result = localizeActionResult("editAgentGrants", failure, locale) as {
          error: string;
          code: string;
        };
        expect(result).not.toHaveProperty("displayPhrases");
        expect(result.code).toBe(failure.code);
        expect(result.error).not.toMatch(/\{\w+\}/);
        seen.add(result.error);
      }
      expect(seen.size, failure.code).toBe(DISPLAY_LOCALES.length);
    }
  });
});
