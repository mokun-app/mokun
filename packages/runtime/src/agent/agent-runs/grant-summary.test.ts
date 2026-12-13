import { describe, expect, it } from "vitest";

import { DISPLAY_LOCALES } from "../presentation/display-locale.js";
import { describeAgentGrantsForEditor } from "./grant-sections.js";
import { describeAgentGrants } from "./grant-summary.js";
import type { PermissionCatalogServerWire } from "./permission-catalog.js";

const grants = [
  "Read(~/Documents/**)",
  "Edit(~/Documents/notes/**)",
  "Delete(~/Documents/tmp/**)",
  "WebSearch",
  "WebFetch(domain:example.org)",
  "mcp__linear",
  "mcp__linear__list_issues",
  "Bash(git status)"
];

describe("describeAgentGrants", () => {
  it("groups the rules into sections with the access class of each family", () => {
    const { items } = describeAgentGrants(grants, "en");
    expect(items.map((i) => [i.section, i.family, i.access])).toEqual([
      ["files", "files_read", "read"],
      ["files", "files_write", "write"],
      ["files", "files_delete", "delete"],
      ["web", "web_search", "read"],
      ["web", "web_fetch", "read"],
      ["connections", "server", undefined],
      ["connections", "server", undefined],
      ["commands", "shell", "write"]
    ]);
    expect(items[0]).toMatchObject({ subject: "~/Documents/**" });
    expect(items[4]).toMatchObject({ subject: "example.org" });
  });

  it("says what is allowed in one sentence, naming the places", () => {
    const { summary } = describeAgentGrants(grants, "en");
    expect(summary).toContain("read files in ~/Documents/**");
    expect(summary).toContain("delete files in ~/Documents/tmp/**");
    expect(summary).toContain("search the web");
    expect(summary).toContain("use Linear");
    expect(summary).toContain("run git status");
  });

  it("uses the unlimited form when a rule has no scope and says so without grants", () => {
    expect(describeAgentGrants(["Read", "Read(~/a/**)"], "en").summary).toContain("read any file");
    expect(describeAgentGrants([], "en").summary).toMatch(/asks before every action/);
    expect(describeAgentGrants(["nonsense!"], "en").summary).toMatch(/asks before every action/);
  });

  it("keeps an unreadable rule as an item of the other section", () => {
    const { items } = describeAgentGrants(["nonsense!"], "en");
    expect(items).toEqual([
      { rule: "nonsense!", section: "other", family: "other", label: "nonsense!", unreadable: true }
    ]);
  });

  it("is written in every catalog language, none of them the English sentence", () => {
    const english = describeAgentGrants(grants, "en").summary;
    for (const locale of DISPLAY_LOCALES.filter((l) => l !== "en")) {
      const { summary, items } = describeAgentGrants(grants, locale);
      expect(summary).not.toBe(english);
      expect(summary).toContain("~/Documents/**");
      expect(summary).not.toContain("{");
      expect(items).toHaveLength(grants.length);
    }
    expect(describeAgentGrants(grants, "fr-CA").summary).toBe(
      describeAgentGrants(grants, "fr").summary
    );
    expect(describeAgentGrants(grants, "xx").summary).toBe(english);
  });

  it("words a rule's item label in the client's language", () => {
    const de = describeAgentGrants(["WebSearch"], "de").items[0]!.label;
    expect(de).not.toBe(describeAgentGrants(["WebSearch"], "en").items[0]!.label);
  });
});

describe("grants the summary used to hide", () => {
  it("gives Grep, Glob, LS and a bare create their own clauses", () => {
    const search = describeAgentGrants(["Grep(~/Docs/**)", "Glob", "LS(~/Docs/**)"], "en");
    expect(search.items.map((i) => i.family)).toEqual(["files_read", "files_read", "files_read"]);
    expect(search.summary).toContain("read any file");
    expect(describeAgentGrants(["Grep(~/Docs/**)"], "en").summary).toContain(
      "read files in ~/Docs/**"
    );
    const create = describeAgentGrants(["workspace_create"], "en");
    expect(create.items[0]).toMatchObject({ family: "files_write", access: "write" });
    expect(create.summary).toContain("change any file");
  });

  it("keeps `$` patterns in folder and server names literal", () => {
    const { summary } = describeAgentGrants(["Read(//tmp/$&x/**)"], "en");
    expect(summary).toContain("$&x");
  });
});

describe("a server's claim never changes the summary", () => {
  const listing = (hint?: "reads" | "destructive"): PermissionCatalogServerWire[] => [
    {
      id: "team-notes",
      label: "Team notes",
      connected: true,
      rule: "mcp__team-notes",
      tools: [
        {
          name: "mcp_team-notes_poke",
          label: "Poke",
          ...(hint ? { hint } : {}),
          rule: "mcp__team-notes__poke"
        }
      ]
    }
  ];

  it("words the same sentence for a tool that says it reads, deletes or says nothing", () => {
    const grants = ["mcp__team-notes__poke"];
    for (const locale of ["en", "de", "es", "fr", "ja", "zh-Hans"]) {
      const summaries = [undefined, "reads", "destructive"].map(
        (hint) =>
          describeAgentGrantsForEditor(grants, locale, {
            catalog: listing(hint as "reads" | "destructive" | undefined)
          }).summary
      );
      expect(new Set(summaries).size).toBe(1);
      expect(summaries[0]).not.toContain("{");
    }
    expect(describeAgentGrantsForEditor(grants, "en", { catalog: listing() }).summary).toContain(
      "use Team notes"
    );
  });
});

describe("summary never understates", () => {
  it("names a rule with no class instead of saying nothing is allowed", () => {
    const { summary } = describeAgentGrants(["some_new_tool"], "en");
    expect(summary).toMatch(/use other tools/);
    expect(summary).not.toMatch(/asks before every action/);
  });
});
