import { describe, expect, it } from "vitest";

import { boundInstructionBody } from "./instruction-section-index.js";

const filler = (n: number): string => "word ".repeat(n).trim();

describe("boundInstructionBody", () => {
  it("returns text under the bound byte-identically", () => {
    const text = `# A\n\n${filler(20)}\n\n## B\nbody`;
    expect(boundInstructionBody(text, text.length, "AGENTS.md")).toBe(text);
    expect(boundInstructionBody(text, 10_000, "AGENTS.md", 3)).toBe(text);
  });

  it("cuts at a heading boundary and indexes the rest with line ranges", () => {
    const text = ["# One", filler(10), "", "## Two", filler(10), "", "## Three", filler(10)].join(
      "\n"
    );
    const out = boundInstructionBody(text, text.indexOf("## Three") - 1, "docs/AGENTS.md");
    const [head = "", tail = ""] = out.split("\n\n[… truncated");
    expect(head).toBe(text.slice(0, text.indexOf("## Three")).trimEnd());
    expect(tail).toContain("- lines 7-8: Three");
    expect(tail).toContain("`docs/AGENTS.md`");
    expect(tail).toContain("workspace_read");
    expect(out).not.toContain("- lines 4-6");
  });

  it("adds the dropped leading-line offset to the ranges", () => {
    const text = ["# One", filler(20), "# Two", "x"].join("\n");
    const out = boundInstructionBody(text, 110, "A.md", 2);
    expect(out).toContain("- lines 5-6: Two");
  });

  it("does not treat # lines inside fenced code as headings", () => {
    const text = ["# One", "```sh", "# comment", "```", "body", "# Two", filler(30)].join("\n");
    const out = boundInstructionBody(text, 40, "A.md");
    expect(out.startsWith("# One\n```sh\n# comment\n```\nbody\n\n[… truncated")).toBe(true);
    expect(out).toContain("- lines 6-7: Two");
    expect(out).not.toContain(": comment");
  });

  it("cuts an oversized first section at a line and indexes its remainder", () => {
    const lines = [
      "# Big",
      ...Array.from({ length: 10 }, (_, i) => `line ${i} ${filler(5)}`),
      "# Next"
    ];
    const text = lines.join("\n");
    const out = boundInstructionBody(text, 60, "A.md");
    const [head = "", tail = ""] = out.split("\n\n[… truncated");
    expect(head.length).toBeLessThanOrEqual(60);
    expect(head.endsWith("\n")).toBe(false);
    expect(tail).toMatch(/- lines \d+-11: rest of "Big"/);
    expect(tail).toContain("- lines 12-12: Next");
  });

  it("is deterministic and still cuts a single endless line", () => {
    const text = "x".repeat(500);
    const a = boundInstructionBody(text, 100, "A.md");
    expect(boundInstructionBody(text, 100, "A.md")).toBe(a);
    expect(a.startsWith("x".repeat(100) + "\n\n[… truncated")).toBe(true);
  });

  it("collapses entries past the cap into one range", () => {
    const text = ["# Top", ...Array.from({ length: 60 }, (_, i) => `## S${i}\nbody`)].join("\n");
    const out = boundInstructionBody(text, 10, "A.md");
    expect(out).toContain("more sections");
    expect(out.match(/^- lines/gm)!.length).toBeLessThanOrEqual(42);
  });
});
