import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { applyAnchoredEditsToFile } from "./anchored-edit.js";
import { makeTempDir } from "@mokun/core/test-support";

const SOURCE = `export function greet(name: string): string {
  const greeting = "Hello";
  return \`\${greeting}, \${name}\`;
}

export const VERSION = "1.0.0";
`;

let dir: string;

beforeEach(async () => {
  dir = await makeTempDir("mokun-block-ops-");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function withSource(content = SOURCE): Promise<string> {
  const file = path.join(dir, "greet.ts");
  await writeFile(file, content, "utf8");
  return file;
}

describe("anchored block ops", () => {
  it("replaces a whole function from its opening line alone", async () => {
    const file = await withSource();
    const result = await applyAnchoredEditsToFile(file, "greet.ts", [
      {
        edit_type: "replace_block",
        anchor: "export function greet(name: string): string {",
        text: "export function greet(name: string): string {\n  return `Hi, ${name}`;\n}"
      }
    ]);
    expect(result.success).toBe(true);
    const written = await readFile(file, "utf8");
    expect(written).toContain("return `Hi, ${name}`;");
    // The closing brace was consumed, not left dangling, and the next
    // declaration survived untouched.
    expect(written).not.toContain('const greeting = "Hello"');
    expect(written).toContain('export const VERSION = "1.0.0";');
  });

  it("reports the resolved span so the model can see what it actually hit", async () => {
    const file = await withSource();
    const result = await applyAnchoredEditsToFile(file, "greet.ts", [
      {
        edit_type: "replace_block",
        anchor: "export function greet(name: string): string {",
        text: 'export function greet(): string {\n  return "hi";\n}'
      }
    ]);
    expect(result.normalizations?.join(" ")).toMatch(/replace_block resolved .* lines 1-4/);
  });

  it("deletes a whole block without a text argument", async () => {
    const file = await withSource();
    const result = await applyAnchoredEditsToFile(file, "greet.ts", [
      { edit_type: "delete_block", anchor: "export function greet(name: string): string {" }
    ]);
    expect(result.success).toBe(true);
    const written = await readFile(file, "utf8");
    expect(written).not.toContain("function greet");
    expect(written).toContain('export const VERSION = "1.0.0";');
  });

  it("inserts after the block END, at sibling depth", async () => {
    const file = await withSource();
    const result = await applyAnchoredEditsToFile(file, "greet.ts", [
      {
        edit_type: "insert_after_block",
        anchor: "export function greet(name: string): string {",
        text: "\nexport const GREETED = true;"
      }
    ]);
    expect(result.success).toBe(true);
    const lines = (await readFile(file, "utf8")).split("\n");
    const closingBrace = lines.findIndex((line) => line === "}");
    const inserted = lines.findIndex((line) => line.includes("GREETED"));
    expect(inserted).toBeGreaterThan(closingBrace);
  });

  it("rejects a block anchor on a single-line statement instead of silently editing one line", async () => {
    const file = await withSource();
    const result = await applyAnchoredEditsToFile(file, "greet.ts", [
      {
        edit_type: "replace_block",
        anchor: 'export const VERSION = "1.0.0";',
        text: 'export const VERSION = "2.0.0";'
      }
    ]);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/No multi-line block begins/);
    // The file is untouched — a rejected edit must never half-apply.
    expect(await readFile(file, "utf8")).toBe(SOURCE);
  });

  it("takes the outermost construct when several nodes open on the same line", async () => {
    const file = await withSource();
    const result = await applyAnchoredEditsToFile(file, "greet.ts", [
      {
        edit_type: "delete_block",
        anchor: "export function greet(name: string): string {"
      }
    ]);
    expect(result.success).toBe(true);
    // `export` was part of the block, so no orphaned keyword is left behind.
    const written = await readFile(file, "utf8");
    expect(written.split("\n")[0]).not.toBe("export");
  });

  it("leaves plain line edits working unchanged", async () => {
    const file = await withSource();
    const result = await applyAnchoredEditsToFile(file, "greet.ts", [
      {
        edit_type: "replace",
        anchor: '  const greeting = "Hello";',
        text: '  const greeting = "Hey";'
      }
    ]);
    expect(result.success).toBe(true);
    expect(await readFile(file, "utf8")).toContain('const greeting = "Hey";');
  });
});

const PAGE = `<body>
<main id="main">
  <section data-title="Opening">
    <h1>Harbour lights</h1>
  </section>
</main>
<script>start();</script>
</body>
`;

describe("anchored block ops with an explicit end_anchor", () => {
  async function withPage(): Promise<string> {
    const file = path.join(dir, "deck.html");
    await writeFile(file, PAGE, "utf8");
    return file;
  }

  it("replaces anchor..end_anchor in a file type without a syntax tree", async () => {
    const file = await withPage();
    const result = await applyAnchoredEditsToFile(file, "deck.html", [
      {
        edit_type: "replace_block",
        anchor: '<main id="main">',
        end_anchor: "</main>",
        text: '<main id="main">\n  <section data-title="Tides"></section>\n</main>'
      }
    ]);
    expect(result.success).toBe(true);
    expect(result.normalizations?.join(" ")).toMatch(
      /replace_block spans anchor to the explicit end_anchor/
    );
    const written = await readFile(file, "utf8");
    expect(written).toContain('<section data-title="Tides"></section>');
    expect(written).not.toContain("Harbour lights");
    expect(written).toContain("<script>start();</script>");
  });

  it("deletes and inserts after an explicit range", async () => {
    const file = await withPage();
    const result = await applyAnchoredEditsToFile(file, "deck.html", [
      {
        edit_type: "delete_block",
        anchor: '  <section data-title="Opening">',
        end_anchor: "  </section>"
      },
      {
        edit_type: "insert_after_block",
        anchor: '<main id="main">',
        end_anchor: "</main>",
        text: "<footer></footer>"
      }
    ]);
    expect(result.success).toBe(true);
    expect(await readFile(file, "utf8")).toBe(
      '<body>\n<main id="main">\n</main>\n<footer></footer>\n<script>start();</script>\n</body>\n'
    );
  });

  it("still refuses a block op with neither a syntax tree nor an end_anchor", async () => {
    const file = await withPage();
    const result = await applyAnchoredEditsToFile(file, "deck.html", [
      { edit_type: "replace_block", anchor: '<main id="main">', text: "<main></main>" }
    ]);
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/give its closing line as end_anchor/);
    expect(await readFile(file, "utf8")).toBe(PAGE);
  });
});
