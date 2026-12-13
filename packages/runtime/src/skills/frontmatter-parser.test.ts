/**
 * Tests for the SKILL.md frontmatter parser and its metadata helpers.
 */

import { describe, expect, it } from "vitest";
import assert from "node:assert";
import {
  parseFrontmatter,
  parseFrontmatterDocument,
  parseSkillDependencies,
  splitAllowedTools
} from "./frontmatter-parser.js";

describe("parseFrontmatter", () => {
  it("parses frontmatter with name and description", () => {
    const raw = `---
name: test-skill
description: A test skill
---

This is the body.`;

    const result = parseFrontmatter(raw);
    assert.strictEqual(result.meta["name"], "test-skill");
    assert.strictEqual(result.meta["description"], "A test skill");
    assert.ok(result.body.includes("This is the body"));
  });

  it.each([
    ["[BETA] Generates reports", "[BETA] Generates reports"],
    ["{WIP} Drafts release notes", "{WIP} Drafts release notes"],
    ['"Quoted" start then text', '"Quoted" start then text']
  ])("keeps a description that merely starts with %s as one string", (value, expected) => {
    const { meta } = parseFrontmatter(`---\nname: x\ndescription: ${value}\n---\nBody.`);
    expect(meta["description"]).toBe(expected);
  });

  it("parses inline array references", () => {
    const raw = `---
name: ref-skill
references: [ref1.md, ref2.md]
---

Body here.`;

    const result = parseFrontmatter(raw);
    assert.deepStrictEqual(result.meta["references"], ["ref1.md", "ref2.md"]);
  });

  it("handles no frontmatter", () => {
    const raw = "Just plain markdown.";
    const result = parseFrontmatter(raw);
    assert.deepStrictEqual(result.meta, {});
    assert.strictEqual(result.body, "Just plain markdown.");
  });

  it("parses multi-line arrays", () => {
    const raw = `---
name: array-skill
references:
  - ref1.md
  - ref2.md
---

Body.`;

    const result = parseFrontmatter(raw);
    assert.deepStrictEqual(result.meta["references"], ["ref1.md", "ref2.md"]);
  });

  it("parses folded scalar blocks (description: >-)", () => {
    const raw = `---
name: deck-builder
description: >-
  Build pixel-perfect slides.
  Second line of description.
---

Body.`;

    const result = parseFrontmatter(raw);
    assert.strictEqual(
      result.meta["description"],
      "Build pixel-perfect slides. Second line of description."
    );
  });

  it("parses inject_assets and inject_allowlist", () => {
    const raw = `---
name: lean-deck
owns_output: true
inject_assets: none
inject_allowlist:
  - reference/mokun.md
---

Body.`;

    const result = parseFrontmatter(raw);
    assert.strictEqual(result.meta["inject_assets"], "none");
    assert.deepStrictEqual(result.meta["inject_allowlist"], ["reference/mokun.md"]);
  });

  it("splits allowed-tools the way the spec defines it (spaces, paren matchers)", () => {
    // Spec: space-separated, and an argument matcher may contain spaces —
    // `Bash(git add *)` is ONE entry, not three.
    expect(splitAllowedTools("Bash(git add *) Bash(jq:*) Read")).toEqual([
      "Bash(git add *)",
      "Bash(jq:*)",
      "Read"
    ]);
    expect(splitAllowedTools("Read Grep")).toEqual(["Read", "Grep"]);
  });

  it("strips brackets/quotes an unterminated flow list leaves on entries (fail closed)", () => {
    expect(splitAllowedTools("[Bash, Write")).toEqual(["Bash", "Write"]);
    expect(splitAllowedTools("[\"Bash\", 'Write'")).toEqual(["Bash", "Write"]);
    expect(splitAllowedTools("Bash, Write]")).toEqual(["Bash", "Write"]);
    expect(splitAllowedTools("[ ]")).toEqual([]);
    expect(splitAllowedTools("Bash(rm:*)")).toEqual(["Bash(rm:*)"]);
    // Off-spec but common in the wild — a comma list clearly means the same.
    expect(splitAllowedTools("Bash, Read, Write")).toEqual(["Bash", "Read", "Write"]);
    expect(splitAllowedTools("   ")).toEqual([]);
  });

  it("keeps hyphenated Agent Skills spec keys", () => {
    // Regression: a `\w+`-only key pattern silently dropped every hyphenated
    // field, so Claude-authored skills lost `allowed-tools` / `argument-hint`
    // / `user-invocable` on import without any parse error.
    const raw = `---
name: last30days
allowed-tools: Bash, Read, Write, WebSearch
argument-hint: 'last30days <topic>'
user-invocable: true
---

Body.`;

    const result = parseFrontmatter(raw);
    assert.strictEqual(result.meta["allowed-tools"], "Bash, Read, Write, WebSearch");
    assert.strictEqual(result.meta["argument-hint"], "last30days <topic>");
    assert.strictEqual(result.meta["user-invocable"], "true");
    assert.strictEqual(result.meta["name"], "last30days");
  });
});

describe("parseSkillDependencies", () => {
  it("parses dependency metadata (legacy tool_groups is ignored)", () => {
    const raw = `---
name: browser-skill
tools: [browser, mcp:github]
mcp_servers:
  - linear
tool_groups: [web]
allowed-tools: ["Read", "Bash(git add, git commit)"]
allow_implicit_invocation: false
products: [mokun, codex]
---

Body.`;

    const { meta } = parseFrontmatter(raw);
    assert.deepStrictEqual(parseSkillDependencies(meta), {
      tools: [
        { type: "tool", value: "browser" },
        { type: "mcp", value: "github" },
        { type: "tool", value: "Read" },
        { type: "tool", value: "Bash(git add, git commit)" },
        { type: "mcp", value: "linear" }
      ],
      mcpServers: ["linear"]
    });
  });
});

describe("Agent Skills invocation fields", () => {
  it("appends when_to_use to the description the catalog sees", () => {
    const raw = `---
name: chart
description: Render a chart from a CSV file.
when_to_use: When the user says "plot this" or uploads sales data.
---

Body.`;
    const meta = parseFrontmatter(raw).meta;
    expect(meta["when_to_use"]).toContain("plot this");
    expect(meta["description"]).toBe("Render a chart from a CSV file.");
  });
});

describe("parseFrontmatter flat projection (real-world shapes)", () => {
  const fm = (yaml: string, body = "Body."): string => `---\n${yaml}\n---\n${body}`;

  const cases: Array<[string, string, Record<string, string | string[]>]> = [
    [
      "Agent Skills spec: nested metadata does not leak into name/description",
      [
        "name: pdf-tools",
        "description: Fill and merge PDFs.",
        "license: Apache-2.0",
        "metadata:",
        "  name: inner-name",
        "  description: inner description",
        "  author: example-org",
        '  version: "1.0"'
      ].join("\n"),
      { name: "pdf-tools", description: "Fill and merge PDFs.", license: "Apache-2.0" }
    ],
    [
      "quoted flow allowed-tools lose their quotes",
      'name: git-helper\nallowed-tools: ["Read", "Bash(git:*)"]',
      { name: "git-helper", "allowed-tools": ["Read", "Bash(git:*)"] }
    ],
    [
      "paren-aware flow allowed-tools",
      "name: x\nallowed-tools: [Bash(git add, git commit), Read]",
      { name: "x", "allowed-tools": ["Bash(git add, git commit)", "Read"] }
    ],
    [
      "plugin-dev skill with version and space-separated allowed-tools",
      [
        "name: hook-development",
        "description: This skill should be used when the user asks to create a hook.",
        "version: 0.1.0",
        "allowed-tools: Read Write Bash(npm run test:*) Grep"
      ].join("\n"),
      {
        name: "hook-development",
        description: "This skill should be used when the user asks to create a hook.",
        version: "0.1.0",
        "allowed-tools": "Read Write Bash(npm run test:*) Grep"
      }
    ],
    [
      "plain multi-line description is kept whole",
      "name: chart\ndescription: Use this skill when\n  the user asks for a chart.",
      { name: "chart", description: "Use this skill when the user asks for a chart." }
    ],
    [
      "trailing comments and escapes",
      "name: demo # id\ndescription: \"He said \\\"go\\\"\"\nargument-hint: 'it''s <topic>'",
      { name: "demo", description: 'He said "go"', "argument-hint": "it's <topic>" }
    ],
    [
      "booleans and numbers project as lowercased source text",
      "name: x\nuser-invocable: True\ndisable-model-invocation: false\npriority: high\nversion: 1.10",
      {
        name: "x",
        "user-invocable": "true",
        "disable-model-invocation": "false",
        priority: "high",
        version: "1.10"
      }
    ],
    [
      "literal description keeps paragraphs and # lines, trailing newline trimmed",
      "name: x\ndescription: |\n  # Title\n  First.\n\n  Second.",
      { name: "x", description: "# Title\nFirst.\n\nSecond." }
    ],
    [
      "sequences of mappings (hooks) are omitted, null keys omitted",
      'name: x\nempty:\nhooks:\n  - matcher: "Bash"\n    command: echo\nrefs:\n  - a.md',
      { name: "x", refs: ["a.md"] }
    ]
  ];

  it.each(cases)("%s", (_label, yaml, expected) => {
    expect(parseFrontmatter(fm(yaml)).meta).toEqual(expected);
  });

  it("detects frontmatter behind a UTF-8 BOM and with CRLF", () => {
    const raw = "\uFEFF---\r\nname: bom-skill\r\ndescription: Has a BOM.\r\n---\r\nBody.";
    const { meta, body } = parseFrontmatter(raw);
    expect(meta).toEqual({ name: "bom-skill", description: "Has a BOM." });
    expect(body).toBe("Body.");
  });

  it("parses an empty frontmatter block", () => {
    expect(parseFrontmatter("---\n---\nBody.")).toEqual({ meta: {}, body: "Body." });
  });

  it("never throws on garbage frontmatter", () => {
    const raw = fm('name: ok\nbad: "unterminated\n  - [\n{: :\ndescription: still here');
    expect(() => parseFrontmatter(raw)).not.toThrow();
    expect(parseFrontmatter(raw).meta["name"]).toBe("ok");
  });
});

describe("parseFrontmatterDocument", () => {
  it("returns nested values for metadata and hooks", () => {
    const raw = [
      "---",
      "name: archify",
      "metadata:",
      "  author: someone",
      "  tags: [diagram, architecture]",
      "hooks:",
      "  PreToolUse:",
      '    - matcher: "Bash"',
      "      hooks:",
      "        - type: command",
      '          command: "echo hi"',
      "---",
      "Body."
    ].join("\n");
    const { data, body } = parseFrontmatterDocument(raw);
    expect(body).toBe("Body.");
    expect(data).toEqual({
      name: "archify",
      metadata: { author: "someone", tags: ["diagram", "architecture"] },
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo hi" }] }]
      }
    });
  });

  it("returns empty data without frontmatter", () => {
    expect(parseFrontmatterDocument("# Title")).toEqual({ data: {}, body: "# Title" });
  });
});
