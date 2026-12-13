import { describe, expect, it } from "vitest";
import { parseYamlSubset } from "./yaml-subset.js";

const cases: Array<[string, string, Record<string, unknown>]> = [
  ["flat scalars", "name: a\ndescription: b", { name: "a", description: "b" }],
  [
    "nested mapping stays nested (no leak to top level)",
    "name: outer\nmetadata:\n  name: inner\n  description: x\ndescription: real",
    { name: "outer", metadata: { name: "inner", description: "x" }, description: "real" }
  ],
  [
    "deeply nested mapping",
    "a:\n  b:\n    c: 1\n  d: two\ne: 3",
    { a: { b: { c: 1 }, d: "two" }, e: 3 }
  ],
  [
    "flow array with quoted items",
    'allowed-tools: ["Read", "Bash(git:*)", \'Write\']',
    { "allowed-tools": ["Read", "Bash(git:*)", "Write"] }
  ],
  [
    "flow array is paren-aware",
    "allowed-tools: [Bash(git add, git commit), Read]",
    { "allowed-tools": ["Bash(git add, git commit)", "Read"] }
  ],
  ["flow array keeps commas inside quotes", 'tags: ["a, b", c]', { tags: ["a, b", "c"] }],
  [
    "flow array spanning lines",
    "tags: [\n  one,\n  two\n]\nnext: x",
    { tags: ["one", "two"], next: "x" }
  ],
  ["empty flow collections", "a: []\nb: {}", { a: [], b: {} }],
  [
    "flow mapping",
    'env: {API_KEY: "x", DEBUG: true, list: [1, 2]}',
    { env: { API_KEY: "x", DEBUG: true, list: [1, 2] } }
  ],
  [
    "block sequence at deeper indent",
    "references:\n  - a.md\n  - b.md",
    { references: ["a.md", "b.md"] }
  ],
  [
    "block sequence at key indent",
    "references:\n- a.md\n- b.md\nafter: 1",
    { references: ["a.md", "b.md"], after: 1 }
  ],
  [
    "sequence of mappings (hooks)",
    [
      "hooks:",
      "  PreToolUse:",
      '    - matcher: "Bash"',
      "      hooks:",
      "        - type: command",
      '          command: "echo hi"',
      "    - matcher: Write",
      "      hooks: []"
    ].join("\n"),
    {
      hooks: {
        PreToolUse: [
          { matcher: "Bash", hooks: [{ type: "command", command: "echo hi" }] },
          { matcher: "Write", hooks: [] }
        ]
      }
    }
  ],
  ["nested sequences", "m:\n  - - a\n    - b\n  - - c", { m: [["a", "b"], ["c"]] }],
  [
    "plain multi-line scalar",
    "description: Use this skill when\n  the user asks for a chart\n  or a plot.\nname: x",
    { description: "Use this skill when the user asks for a chart or a plot.", name: "x" }
  ],
  [
    "plain multi-line scalar keeps blank-line paragraph breaks",
    "description: first\n\n  second\nname: x",
    { description: "first\nsecond", name: "x" }
  ],
  [
    "trailing comments stripped from plain values",
    "name: foo # the id\nversion: 1.2.0   # semver\n# full-line comment\nurl: http://x.y/#frag",
    { name: "foo", version: "1.2.0", url: "http://x.y/#frag" }
  ],
  [
    "comments after quoted values",
    'name: "a # not a comment" # comment',
    { name: "a # not a comment" }
  ],
  [
    "double-quoted escapes",
    'd: "say \\"hi\\"\\nnext\\tTab \\u00e9 \\\\ end"',
    { d: 'say "hi"\nnext\tTab é \\ end' }
  ],
  ["single-quoted doubled quote", "d: 'it''s here'", { d: "it's here" }],
  ["multi-line double-quoted scalar folds", 'd: "one\n  two\n\n  three"', { d: "one two\nthree" }],
  [
    "literal block keeps blank lines and # lines",
    "d: |\n  # Heading\n  line one\n\n  line two\nnext: x",
    { d: "# Heading\nline one\n\nline two\n", next: "x" }
  ],
  [
    "literal block keeps relative indentation",
    "d: |-\n  def f():\n      return 1\nnext: x",
    { d: "def f():\n    return 1", next: "x" }
  ],
  [
    "folded block keeps paragraphs",
    "d: >\n  para one\n  continues\n\n  para two\n",
    { d: "para one continues\npara two\n" }
  ],
  ["folded strip chomping", "d: >-\n  a\n  b\n\nnext: 1", { d: "a b", next: 1 }],
  ["literal keep chomping", "d: |+\n  a\n\n\nnext: 1", { d: "a\n\n\n", next: 1 }],
  [
    "typed plain scalars",
    "a: true\nb: False\nc: 42\nd: 1.5\ne: ~\nf: null\ng:\nh: 0x1F\ni: 1.0.0",
    { a: true, b: false, c: 42, d: 1.5, e: null, f: null, g: null, h: "0x1F", i: "1.0.0" }
  ],
  ["quoted numbers stay strings", "v: \"1.0\"\nw: '2'", { v: "1.0", w: "2" }],
  ["quoted keys", "\"quoted key\": 1\n'single key': 2", { "quoted key": 1, "single key": 2 }],
  ["CRLF line endings", "name: a\r\nlist:\r\n  - x\r\n", { name: "a", list: ["x"] }],
  ["BOM before content", "\uFEFFname: a", { name: "a" }],
  [
    "colon inside a plain value",
    "description: Use when: the user says hi",
    { description: "Use when: the user says hi" }
  ],
  [
    "URL values keep their colon",
    "homepage: https://example.com/a",
    { homepage: "https://example.com/a" }
  ],
  [
    "space-separated allowed-tools stays one string",
    "allowed-tools: Bash(git add *) Bash(jq:*) Read",
    { "allowed-tools": "Bash(git add *) Bash(jq:*) Read" }
  ],
  ["sequence item scalars are typed", "xs:\n  - 1\n  - yes\n  - 'q'", { xs: [1, "yes", "q"] }]
];

/** A flow collection or quoted scalar followed by more text is a plain scalar. */
const trailingTextCases: Array<[string, string, Record<string, unknown>]> = [
  [
    "[tag] prefix keeps the whole description",
    "description: [BETA] Generates reports\nname: x",
    { description: "[BETA] Generates reports", name: "x" }
  ],
  [
    "{tag} prefix keeps the key",
    "description: {WIP} Draft skill\nname: x",
    { description: "{WIP} Draft skill", name: "x" }
  ],
  [
    "leading double-quoted phrase keeps the rest",
    'description: "Quoted" start then text',
    { description: '"Quoted" start then text' }
  ],
  [
    "leading single-quoted phrase keeps the rest",
    "description: 'Quoted' start then text",
    { description: "'Quoted' start then text" }
  ],
  [
    "trailing text still strips its comment",
    "description: [BETA] Generates reports # note",
    { description: "[BETA] Generates reports" }
  ],
  [
    "trailing text continues onto the next line",
    "description: [BETA] Generates\n  weekly reports\nname: x",
    { description: "[BETA] Generates weekly reports", name: "x" }
  ],
  ["sequence item with trailing text", "xs:\n  - [a] b\n  - c", { xs: ["[a] b", "c"] }],
  ["flow followed by a comment stays a flow", "tags: [a, b] # note", { tags: ["a", "b"] }],
  ["quote followed by a comment stays quoted", "d: 'x' # note", { d: "x" }],
  [
    "multi-line flow collection with dedented close",
    "tags: [\n  one,\n  two\n] # done\nnext: x",
    { tags: ["one", "two"], next: "x" }
  ],
  [
    "multi-line flow mapping",
    "env:\n  vars: {A: 1,\n    B: two}\nnext: x",
    { env: { vars: { A: 1, B: "two" } }, next: "x" }
  ],
  [
    "multi-line flow with trailing text on its closing line",
    "d: [a,\n  b] and more\nnext: x",
    { d: "[a, b] and more", next: "x" }
  ],
  [
    "unterminated flow does not swallow later keys",
    "description: [WIP draft skill\nname: x",
    { description: "[WIP draft skill", name: "x" }
  ]
];

describe("parseYamlSubset", () => {
  it.each(cases)("%s", (_label, yaml, expected) => {
    expect(parseYamlSubset(yaml)).toEqual(expected);
  });

  it.each(trailingTextCases)("%s", (_label, yaml, expected) => {
    expect(parseYamlSubset(yaml)).toEqual(expected);
  });

  it("degrades instead of throwing on malformed input", () => {
    const bad = [
      'a: "unterminated\nb: 1',
      "a: [1, 2\nb: 2",
      "  - stray\nname: x",
      "name: x\n    weird indent: y\n  mid: z\nlast: 1",
      ": no key\n- \n-\n{",
      "\t\tname: tabs"
    ];
    for (const yaml of bad) {
      expect(() => parseYamlSubset(yaml)).not.toThrow();
    }
    expect(parseYamlSubset("  - stray\nname: x")).toMatchObject({ name: "x" });
    expect(parseYamlSubset("name: x\n    weird indent: y\n  mid: z\nlast: 1")).toMatchObject({
      last: 1
    });
  });

  it("a stray plain line before the first key does not swallow the keys after it", () => {
    expect(parseYamlSubset("]\nname: x\ndescription: y")).toEqual({ name: "x", description: "y" });
    expect(parseYamlSubset("just words\nname: x")).toEqual({ name: "x" });
  });

  it("keeps a `__proto__` key as own data instead of setting the prototype", () => {
    const parsed = parseYamlSubset("__proto__:\n  polluted: yes\nname: x");
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype);
    expect(Object.hasOwn(parsed, "__proto__")).toBe(true);
    expect(parsed.polluted).toBeUndefined();
    expect(parsed.name).toBe("x");
  });
});
