import {
  chmod,
  lstat,
  mkdir,
  readdir,
  readFile,
  stat,
  symlink,
  utimes,
  writeFile
} from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { WorkspaceRead } from "./workspace-read.js";
import { FileLock, ReadStateTracker } from "../workspace-write/guards.js";
import { isPartialReplaceCommit, WorkspaceWriteTools } from "./workspace-write.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("workspace sandbox symlink safety", () => {
  it("refuses to read through a symlink that targets outside the workspace", async () => {
    const base = await makeTempDir("mokun-workspace-sandbox-");
    const root = path.join(base, "workspace");
    const outside = path.join(base, "outside.txt");
    await mkdir(root);
    await writeFile(outside, "outside secret\n", "utf8");
    await symlink(outside, path.join(root, "link.txt"));

    const result = await new WorkspaceRead(root).execute("link.txt");

    expect(result.success).toBe(false);
    expect("error" in result ? result.error : "").toMatch(/escapes workspace sandbox/);
  });

  it("refuses to write through a symlink that targets outside the workspace", async () => {
    const base = await makeTempDir("mokun-workspace-sandbox-");
    const root = path.join(base, "workspace");
    const outside = path.join(base, "outside.txt");
    await mkdir(root);
    await writeFile(outside, "outside original\n", "utf8");
    await symlink(outside, path.join(root, "link.txt"));

    await expect(new WorkspaceWriteTools(root).create("link.txt", "changed\n")).rejects.toThrow(
      /escapes workspace sandbox/
    );
    await expect(readFile(outside, "utf8")).resolves.toBe("outside original\n");
  });
});

describe("WorkspaceWriteTools append safety", () => {
  it("refuses duplicate append blocks that are already present", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    const section = [
      "export function renderPortfolioCard(item: PortfolioItem): string {",
      "  const title = item.title.trim();",
      "  const summary = item.summary.trim();",
      "  return `<article><h2>${title}</h2><p>${summary}</p></article>`;",
      "}"
    ].join("\n");

    await tools.create(
      "src/cards.ts",
      "export interface PortfolioItem { title: string; summary: string; }\n"
    );
    await tools.append("src/cards.ts", section);

    await expect(tools.append("src/cards.ts", section)).rejects.toThrow(
      /workspace_append refused duplicate content/
    );
  });

  it("inserts a newline boundary when appending to a file without trailing newline", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("src/tokens.ts", "export const spacing = 8;");
    const result = await tools.append("src/tokens.ts", "export const radius = 12;\n");

    await expect(readFile(path.join(root, "src/tokens.ts"), "utf8")).resolves.toBe(
      "export const spacing = 8;\nexport const radius = 12;\n"
    );
    expect(result.boundary_newline_inserted).toBe(true);
    expect(result.warning).toBeUndefined();
    expect(result.bytes).toBe(Buffer.byteLength("\nexport const radius = 12;\n"));
  });

  it("keeps the structure warning when a boundary-newline append also breaks the file", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("src/limits.ts", "export const max = 4;");
    const result = await tools.append("src/limits.ts", "export const min = ;\n");

    expect(result.boundary_newline_inserted).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    expect(result.warning).not.toMatch(/newline/i);
  });

  it("reports no boundary fact when the file already ends with a newline", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("notes/list.md", "- one\n");
    const result = await tools.append("notes/list.md", "- two\n");

    expect(result.boundary_newline_inserted).toBeUndefined();
    expect(result.warning).toBeUndefined();
  });

  it("warns when appending import declarations into an existing TypeScript module (still writes)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("src/auth.ts", "export const authReady = true;\n");

    const result = await tools.append("src/auth.ts", 'import { cookies } from "next/headers";\n');
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    expect(result.structure_issues?.some((issue) => /import/i.test(issue))).toBe(true);
    await expect(readFile(path.join(root, "src/auth.ts"), "utf8")).resolves.toContain(
      'import { cookies } from "next/headers";'
    );
  });

  it("warns when appends turn a previously valid TypeScript file invalid (still writes)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("src/config.ts", "export const config = { ready: true };\n");

    const result = await tools.append("src/config.ts", "export const broken = ;\n");
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    await expect(readFile(path.join(root, "src/config.ts"), "utf8")).resolves.toContain(
      "export const broken = ;"
    );
  });

  it("allows an initial incomplete TypeScript chunk so large-file chunking still works", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await expect(
      tools.create("src/big.ts", "export function buildPage() {\n")
    ).resolves.toMatchObject({
      success: true,
      path: "src/big.ts"
    });
  });

  it("warns when appending a top-level Python import (still writes)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("app/main.py", "def ready():\n    return True\n");

    const result = await tools.append("app/main.py", "import os\n");
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    await expect(readFile(path.join(root, "app/main.py"), "utf8")).resolves.toContain("import os");
  });

  it.each([
    ["cmd/server.go", "func main() {}\n", "package main\n"],
    ["src/main.c", "int main(void) { return 0; }\n", "#include <stdio.h>\n"],
    ["Sources/App.swift", "let ready = true\n", "import Foundation\n"],
    ["src/theme.css", "#app { color: red; }\n", "@import url('./reset.css');\n"]
  ])(
    "warns on language/file prologues appended into %s (still writes)",
    async (filePath, initial, appended) => {
      const root = await makeTempDir("mokun-workspace-write-");
      const tools = new WorkspaceWriteTools(root);

      await tools.create(filePath, initial);

      const result = await tools.append(filePath, appended);
      expect(result.success).toBe(true);
      expect(result.warning).toMatch(/WRITE STRUCTURE/);
      await expect(readFile(path.join(root, filePath), "utf8")).resolves.toContain(
        appended.trim().slice(0, 12)
      );
    }
  );

  it("warns when appends unbalance a previously valid Python file (still writes)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("app/main.py", "def ready():\n    return True\n");

    const result = await tools.append("app/main.py", "def broken():\n    return (\n");
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    await expect(readFile(path.join(root, "app/main.py"), "utf8")).resolves.toContain(
      "def broken():"
    );
  });

  it("allows an initial incomplete Python chunk for large-file chunking", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await expect(
      tools.create("app/main.py", "def build_page():\n    return (\n")
    ).resolves.toMatchObject({
      success: true,
      path: "app/main.py"
    });
  });

  it("allows multi-line TS/TSX imports in workspace_create (not body-before-import)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    const content = `"use client";

import { useEffect, useState } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function AdminPagesList() {
  const [pages, setPages] = useState([]);
  useEffect(() => {}, []);
  return <Card><CardHeader><CardTitle>Pages</CardTitle></CardHeader><CardContent><Button>New</Button></CardContent></Card>;
}
`;
    await expect(tools.create("src/app/admin/pages/page.tsx", content)).resolves.toMatchObject({
      success: true,
      path: "src/app/admin/pages/page.tsx"
    });
  });

  it("allows CSS @import after a multi-line banner comment (not body-before-import)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    const content = `/* ============================================
   AURUM — Architectural Studio
   Premium Dark Theme
   ============================================ */

@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap');

:root {
  --accent: #c8a45e;
}
`;
    await expect(tools.create("css/styles.css", content)).resolves.toMatchObject({
      success: true,
      path: "css/styles.css"
    });
  });

  it("warns on @import after real CSS body rules (still writes)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    const content = `:root { --accent: #c8a45e; }

@import url('./reset.css');
`;
    const result = await tools.create("css/bad.css", content);
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    expect(result.structure_issues?.some((issue) => /import directive/i.test(issue))).toBe(true);
    await expect(readFile(path.join(root, "css/bad.css"), "utf8")).resolves.toContain("@import");
  });

  it("warns when appends break a previously valid stylesheet (still writes)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("src/styles.css", ".card { color: red; }\n");

    const result = await tools.append("src/styles.css", ".hero {\n  color: blue;\n");
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    await expect(readFile(path.join(root, "src/styles.css"), "utf8")).resolves.toContain(".hero {");
  });

  it("warns when appends duplicate HTML document roots (still writes)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    await tools.create("index.html", "<!doctype html>\n<html><body>Hello</body></html>\n");

    const result = await tools.append(
      "index.html",
      "<!doctype html>\n<html><body>Again</body></html>\n"
    );
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    await expect(readFile(path.join(root, "index.html"), "utf8")).resolves.toContain("Again");
  });

  it("allows HTML with <body> mentioned only inside comments (deck starter scaffolds)", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    const deck = `<!DOCTYPE html>
<!-- set <body class="route-a"> then replace slides -->
<html>
<head><title>Deck</title></head>
<body class="route-b" data-mode="read">
<section class="v-slide">Hi</section>
</body>
</html>
`;

    await expect(tools.write("skill_output/_src_credits.html", deck)).resolves.toMatchObject({
      success: true,
      path: "skill_output/_src_credits.html"
    });
  });

  it("auto-repairs invalid JSON writes and notes the repair", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    const result = await tools.create("config.json", '{ "ready": true,\n');
    expect(result.success).toBe(true);
    expect(result.stored_differs?.[0]).toMatch(/invalid and repaired/i);
    const written = await readFile(path.join(root, "config.json"), "utf8");
    expect(JSON.parse(written)).toEqual({ ready: true });
  });

  it("still warns when JSON cannot be repaired", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);

    // Leading prose is not stripped for document writes — stays invalid.
    const result = await tools.create("config.json", 'not-json {"ready": true}');
    expect(result.success).toBe(true);
    expect(result.warning).toMatch(/WRITE STRUCTURE/);
    expect(result.structure_issues?.some((issue) => /invalid JSON/i.test(issue))).toBe(true);
  });

  it("still refuses appending into a non-empty JSON file", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    await tools.create("config.json", '{ "ready": true }\n');
    await expect(tools.append("config.json", ', "x": 1\n')).rejects.toThrow(
      /Refusing workspace_append on JSON/
    );
  });

  it("refuses text writes on Office binaries without naming a tool", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    const spec = JSON.stringify({ blocks: [{ paragraph: "chapter two" }] });

    await expect(tools.append("artifacts/documents/paper.docx", spec)).rejects.toThrow(
      /binary OOXML container/
    );
    await expect(tools.create("artifacts/documents/paper.docx", spec)).rejects.toThrow(
      /binary OOXML container/
    );
    await expect(tools.create("workbook.xlsx", '{"sheets":[]}')).rejects.toThrow(
      /binary OOXML container/
    );
    await expect(tools.replace("deck.pptx", "old", "new")).rejects.toThrow(
      /binary OOXML container/
    );
  });
});

describe("WorkspaceWriteTools JSON files are stored as sent", () => {
  const jsonc =
    '{\n  // strict mode\n  "compilerOptions": {\n    "strict": true, /* keep */\n    "lib": [\n      "es2022",\n      "dom",\n    ],\n  },\n}\n';

  it.each([
    ["minified object", '{"port": 8080}'],
    ["minified, no spaces", '{"a":[1,2,{"b":null}]}'],
    ["jsonc with comments and trailing commas", jsonc],
    ["crlf pretty", '{\r\n  "a": 1\r\n}\r\n']
  ])("create keeps %s byte for byte", async (_name, text) => {
    const root = await makeTempDir("mokun-json-asis-");
    const result = await new WorkspaceWriteTools(root).create("data.json", text);
    expect(result.stored_differs).toBeUndefined();
    expect(result.bytes).toBe(Buffer.byteLength(text));
    await expect(readFile(path.join(root, "data.json"), "utf8")).resolves.toBe(text);
  });

  it("repairs a new invalid document and states that the stored text differs", async () => {
    const root = await makeTempDir("mokun-json-repair-");
    const result = await new WorkspaceWriteTools(root).create("c.json", '{"a": 1, "b": "x');
    expect(result.stored_differs).toEqual([expect.stringMatching(/invalid and repaired/)]);
    const stored = await readFile(path.join(root, "c.json"), "utf8");
    expect(JSON.parse(stored)).toMatchObject({ a: 1 });
  });

  it("a one-line replace in a JSONC file leaves comments and layout elsewhere alone", async () => {
    const root = await makeTempDir("mokun-jsonc-edit-");
    await writeFile(path.join(root, "tsconfig.json"), jsonc, "utf8");
    const result = await new WorkspaceWriteTools(root).replace(
      "tsconfig.json",
      '"strict": true',
      '"strict": false'
    );
    expect(result.stored_differs).toBeUndefined();
    await expect(readFile(path.join(root, "tsconfig.json"), "utf8")).resolves.toBe(
      jsonc.replace('"strict": true', '"strict": false')
    );
  });

  it("an edit of package.json keeps key order and the indentation of untouched lines", async () => {
    const root = await makeTempDir("mokun-pkg-edit-");
    const pkg = '{\n\t"name": "demo",\n\t"version": "1.0.0",\n\t"scripts": { "a": "x" }\n}\n';
    await writeFile(path.join(root, "package.json"), pkg, "utf8");
    await new WorkspaceWriteTools(root).replace("package.json", '"1.0.0"', '"1.0.1"');
    await expect(readFile(path.join(root, "package.json"), "utf8")).resolves.toBe(
      pkg.replace("1.0.0", "1.0.1")
    );
  });

  it("an edit that breaks a strict JSON file is still repaired and reported", async () => {
    const root = await makeTempDir("mokun-json-break-");
    await writeFile(path.join(root, "a.json"), '{\n  "a": 1,\n  "b": 2\n}\n', "utf8");
    const result = await new WorkspaceWriteTools(root).replace("a.json", '"b": 2', '"b": ');
    expect(result.stored_differs).toEqual([expect.stringMatching(/invalid and repaired/)]);
  });

  it("replace sees the real bytes: a no-op replace after a create is NO CHANGE, a real one writes", async () => {
    const root = await makeTempDir("mokun-json-roundtrip-");
    const tools = new WorkspaceWriteTools(root);
    await tools.create("cfg.json", '{"port": 8080}');
    await expect(readFile(path.join(root, "cfg.json"), "utf8")).resolves.toBe('{"port": 8080}');
    await expect(
      tools.replace("cfg.json", '{"port": 8080}', '{"port": 8080}')
    ).resolves.toMatchObject({
      unchanged: true
    });
    await expect(tools.replace("cfg.json", "8080", "9090")).resolves.toMatchObject({
      success: true
    });
    await expect(readFile(path.join(root, "cfg.json"), "utf8")).resolves.toBe('{"port": 9090}');
  });
});

describe("WorkspaceWriteTools JSON structure matrix", () => {
  const strict = '{\n  "a": 1,\n  "b": 2\n}\n';
  const jsonc = '{\n  // note\n  "a": 1,\n  "b": 2,\n}\n';
  const issuesOf = (r: { structure_issues?: string[] }) => r.structure_issues ?? [];

  it("create: strict is silent, new JSONC-only gets the strict-parser note, garbage keeps invalid JSON", async () => {
    const root = await makeTempDir("mokun-json-matrix-");
    const tools = new WorkspaceWriteTools(root);
    expect(issuesOf(await tools.create("a.json", strict))).toEqual([]);
    const note = issuesOf(await tools.create("b.json", jsonc));
    expect(note).toHaveLength(1);
    expect(note[0]).toMatch(/comment at line 2.*strict JSON parsers/);
    expect(issuesOf(await tools.create("c.json", '{"a": 1,}'))[0]).toMatch(
      /trailing comma at line 1/
    );
    await expect(readFile(path.join(root, "b.json"), "utf8")).resolves.toBe(jsonc);
    expect(issuesOf(await tools.create("d.json", "not-json {"))[0]).toMatch(/^invalid JSON/);
  });

  it("append: a new JSONC-only file gets the note", async () => {
    const root = await makeTempDir("mokun-json-matrix-");
    const result = await new WorkspaceWriteTools(root).append("e.json", '{"a": 1,}');
    expect(issuesOf(result)[0]).toMatch(/trailing comma/);
  });

  it("replace: JSONC to JSONC is silent; strict to JSONC gets the note; strict to strict is silent", async () => {
    const root = await makeTempDir("mokun-json-matrix-");
    const tools = new WorkspaceWriteTools(root);
    await writeFile(path.join(root, "t.json"), jsonc, "utf8");
    await writeFile(path.join(root, "s.json"), strict, "utf8");
    expect(issuesOf(await tools.replace("t.json", '"a": 1', '"a": 5'))).toEqual([]);
    expect(issuesOf(await tools.replace("s.json", '"a": 1', '"a": 5'))).toEqual([]);
    const broke = await tools.replace("s.json", '"b": 2', '"b": 2, // two\n  "c": 3,');
    expect(issuesOf(broke)[0]).toMatch(/comment at line 3/);
  });

  it("replace: an edit of a non-strict file that leaves it invalid keeps invalid JSON", async () => {
    const root = await makeTempDir("mokun-json-matrix-");
    const tools = new WorkspaceWriteTools(root);
    await writeFile(path.join(root, "t.json"), jsonc, "utf8");
    const r = await tools.replace("t.json", '"a": 1,', '"a": ');
    expect(issuesOf(r)[0]).toMatch(/^invalid JSON/);
  });
});

describe("WorkspaceWriteTools edits after an outside change", () => {
  async function externallyChanged(text: string) {
    const root = await makeTempDir("mokun-external-edit-");
    const file = path.join(root, "app.ts");
    await writeFile(file, "const a = 1;\n", "utf8");
    const tracker = new ReadStateTracker();
    tracker.record(file, (await stat(file)).mtimeMs, "const a = 1;\n");
    await writeFile(file, text, "utf8");
    tracker.markExternalModification(file);
    return { root, file, tools: new WorkspaceWriteTools(root, { tracker }) };
  }

  it("applies a replace whose old_string matches the new bytes", async () => {
    const { file, tools } = await externallyChanged("const a = 1; // formatted\n");
    await expect(tools.replace("app.ts", "const a = 1;", "const a = 2;")).resolves.toMatchObject({
      success: true
    });
    await expect(readFile(file, "utf8")).resolves.toBe("const a = 2; // formatted\n");
  });

  it("reports the ordinary match miss when old_string is stale", async () => {
    const { tools } = await externallyChanged("const b = 5;\n");
    await expect(tools.replace("app.ts", "const a = 1;", "const a = 2;")).rejects.toThrow(
      /old_string not found/
    );
  });

  it("applies replaceMany the same way", async () => {
    const { file, tools } = await externallyChanged("let x = 1;\nlet y = 2;\n");
    await tools.replaceMany("app.ts", [{ oldText: "let y = 2;", newText: "let y = 3;" }]);
    await expect(readFile(file, "utf8")).resolves.toBe("let x = 1;\nlet y = 3;\n");
  });

  it("still refuses a full overwrite of a file that changed outside", async () => {
    const { tools } = await externallyChanged("const a = 1; // formatted\n");
    await expect(tools.write("app.ts", "const a = 9;\n")).rejects.toThrow(
      /modified outside the agent/
    );
  });
});

describe("WorkspaceWriteTools read-before-write guard", () => {
  it("allows workspace_create on a missing file without a prior read", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tracker = new ReadStateTracker();
    const tools = new WorkspaceWriteTools(root, { tracker });

    await expect(
      tools.write("package.json", '{ "name": "portfolio", "private": true }\n')
    ).resolves.toMatchObject({
      success: true,
      path: "package.json"
    });
    await expect(readFile(path.join(root, "package.json"), "utf8")).resolves.toContain(
      '"name": "portfolio"'
    );
  });

  it("overwrites an existing file the tracker never saw", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tracker = new ReadStateTracker();
    const tools = new WorkspaceWriteTools(root, { tracker });
    await writeFile(path.join(root, "package.json"), '{ "name": "old" }\n', "utf8");

    await expect(tools.write("package.json", '{ "name": "new" }\n')).resolves.toMatchObject({
      success: true
    });
    await expect(readFile(path.join(root, "package.json"), "utf8")).resolves.toContain("new");
  });

  it("refuses an overwrite of a file that changed since it was read", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const file = path.join(root, "package.json");
    await writeFile(file, '{ "name": "old" }\n', "utf8");
    const tracker = new ReadStateTracker();
    tracker.record(file, (await stat(file)).mtimeMs, '{ "name": "old" }\n');
    await writeFile(file, '{ "name": "other" }\n', "utf8");
    const tools = new WorkspaceWriteTools(root, { tracker });

    await expect(tools.write("package.json", '{ "name": "new" }\n')).rejects.toThrow(
      /changed since you last read it/
    );
  });
});

describe("WorkspaceWriteTools.replaceMany", () => {
  async function workspaceWith(
    content: string
  ): Promise<{ root: string; tools: WorkspaceWriteTools }> {
    const root = await makeTempDir("mokun-replace-many-");
    await writeFile(path.join(root, "app.ts"), content, "utf8");
    return { root, tools: new WorkspaceWriteTools(root) };
  }

  it("applies several edits to one file in a single pass", async () => {
    const { root, tools } = await workspaceWith("const a = 1;\nconst b = 2;\nconst c = 3;\n");

    const result = await tools.replaceMany("app.ts", [
      { oldText: "const a = 1;", newText: "const a = 10;" },
      { oldText: "const c = 3;", newText: "const c = 30;" }
    ]);

    expect(result.success).toBe(true);
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe(
      "const a = 10;\nconst b = 2;\nconst c = 30;\n"
    );
  });

  it("lets a later edit see the result of an earlier one", async () => {
    const { root, tools } = await workspaceWith("value = OLD;\n");

    await tools.replaceMany("app.ts", [
      { oldText: "OLD", newText: "MIDDLE" },
      { oldText: "MIDDLE", newText: "NEW" }
    ]);

    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe("value = NEW;\n");
  });

  it("keeps the file byte-identical when a later edit misses", async () => {
    const original = "const a = 1;\nconst b = 2;\nconst c = 3;\n";
    const { root, tools } = await workspaceWith(original);

    let diagnostic: any;
    try {
      await tools.replaceMany("app.ts", [
        { oldText: "const a = 1;", newText: "const a = 10;" },
        { oldText: "does not exist", newText: "irrelevant" },
        { oldText: "const c = 3;", newText: "const c = 30;" }
      ]);
    } catch (error) {
      diagnostic = JSON.parse((error as Error).message);
    }
    expect(diagnostic).toMatchObject({
      kind: "diagnostic",
      class: "match_miss",
      evidence: {
        committed: false,
        matched_indices: [0],
        edits_requested: 3,
        edits_applied: 0,
        failed_index: 1
      }
    });
    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe(original);
  });

  it("writes nothing when the first edit misses", async () => {
    const original = "const a = 1;\nconst b = 2;\n";
    const { root, tools } = await workspaceWith(original);

    await expect(
      tools.replaceMany("app.ts", [
        { oldText: "does not exist", newText: "irrelevant" },
        { oldText: "const a = 1;", newText: "const a = 10;" }
      ])
    ).rejects.toThrow(/edits\[0\]/);

    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe(original);
  });

  it("recognizes only legacy persisted prefix-commit results", async () => {
    expect(
      isPartialReplaceCommit(JSON.stringify({ success: false, partial: true, edits_applied: 1 }))
    ).toBe(true);
    expect(isPartialReplaceCommit(JSON.stringify({ success: false, error: "miss" }))).toBe(false);
    expect(isPartialReplaceCommit(JSON.stringify({ success: true, edits_applied: 1 }))).toBe(false);
  });

  it("honors replace_all per edit", async () => {
    const { root, tools } = await workspaceWith("x = 1; x = 1; y = 2;\n");

    await tools.replaceMany("app.ts", [{ oldText: "x = 1;", newText: "x = 9;", replaceAll: true }]);

    await expect(readFile(path.join(root, "app.ts"), "utf8")).resolves.toBe(
      "x = 9; x = 9; y = 2;\n"
    );
  });

  it("refuses a duplicate needle without replace_all, naming the lines, and writes nothing", async () => {
    const widget =
      '          <li><i class="ph ph-check-circle" style="width:20px;height:20px;color:var(--color-accent);"></i><span>Mitgliedsbetrieb</span></li>';
    const original = `<div class="container" style="max-width:900px;">\n${widget}\n${widget}\n${widget}\n`;
    const { root, tools } = await workspaceWith(original);
    const edits = [
      {
        oldText: '<div class="container" style="max-width:900px;">',
        newText: '<div class="container container-medium">'
      },
      {
        oldText: widget,
        newText:
          '          <li><i class="ph ph-check-circle icon-md icon-accent"></i><span>Mitgliedsbetrieb</span></li>'
      }
    ];
    await expect(tools.replaceMany("app.ts", edits)).rejects.toThrow(
      /matched 3 times \(lines 2, 3, 4\)/
    );
    expect(await readFile(path.join(root, "app.ts"), "utf8")).toBe(original);

    const result = await tools.replaceMany("app.ts", [
      edits[0]!,
      { ...edits[1]!, replaceAll: true }
    ]);
    expect(result.success).toBe(true);
    expect(result.edits_applied).toBe(2);
    const content = await readFile(path.join(root, "app.ts"), "utf8");
    expect(content).toContain("container-medium");
    expect(content).not.toContain("width:20px");
    expect(content.split("icon-md").length - 1).toBe(3);
  });

  it("rejects an empty batch rather than writing an unchanged file", async () => {
    const { tools } = await workspaceWith("noop\n");
    await expect(tools.replaceMany("app.ts", [])).rejects.toThrow(/edits array is empty/);
  });
});

describe("WorkspaceWriteTools leave a root .gitignore as written", () => {
  it("stores the model's .gitignore byte for byte on create", async () => {
    const root = await makeTempDir("mokun-gitignore-create-");
    const tools = new WorkspaceWriteTools(root);
    const result = await tools.create(".gitignore", "node_modules/\n");
    expect(result.stored_differs).toBeUndefined();
    await expect(readFile(path.join(root, ".gitignore"), "utf8")).resolves.toBe("node_modules/\n");
  });

  it("appends only what the model sent to an existing .gitignore", async () => {
    const root = await makeTempDir("mokun-gitignore-append-");
    const tools = new WorkspaceWriteTools(root);
    await writeFile(path.join(root, ".gitignore"), "node_modules/\n", "utf8");
    await tools.append(".gitignore", ".env\n");
    await expect(readFile(path.join(root, ".gitignore"), "utf8")).resolves.toBe(
      "node_modules/\n.env\n"
    );
  });
});

describe("WorkspaceWriteTools replace that changes nothing", () => {
  const page = "<html>\n  <body>\n    <p>a</p>\n  </body>\n</html>\n";

  it("reports a replace whose new_string equals the match as unchanged", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    await tools.create("index.html", page);
    const result = await tools.replace("index.html", "<p>a</p>", "<p>a</p>");
    expect(result).toMatchObject({ unchanged: true, additions: 0, deletions: 0 });
    expect(result.warning).toContain("NO CHANGE");
  });

  it("reports a no-op batch with zero applied edits", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    await tools.create("index.html", page);
    const result = await tools.replaceMany("index.html", [
      { oldText: "<p>a</p>", newText: "<p>a</p>" }
    ]);
    expect(result).toMatchObject({ unchanged: true, edits_applied: 0 });
  });

  it("leaves a file of a cross-file batch untouched when its edit changes nothing", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    await tools.create("index.html", page);
    await tools.create("about.html", page);
    const past = new Date("2020-01-01T00:00:00Z");
    await utimes(path.join(root, "about.html"), past, past);
    const result = await tools.replaceManyAcrossFiles([
      { relativePath: "index.html", edits: [{ oldText: "<p>a</p>", newText: "<p>b</p>" }] },
      { relativePath: "about.html", edits: [{ oldText: "<p>a</p>", newText: "<p>a</p>" }] }
    ]);
    expect(result.files.map((file) => [file.path, file.unchanged ?? false])).toEqual([
      ["index.html", false],
      ["about.html", true]
    ]);
    expect((await stat(path.join(root, "about.html"))).mtime).toEqual(past);
    expect(await readFile(path.join(root, "index.html"), "utf8")).toContain("<p>b</p>");
  });

  it("merges batches naming one file under two spellings instead of deadlocking", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    await tools.create("index.html", page);
    const result = await Promise.race([
      tools.replaceManyAcrossFiles([
        { relativePath: "index.html", edits: [{ oldText: "<p>a</p>", newText: "<p>b</p>" }] },
        { relativePath: "./index.html", edits: [{ oldText: "<p>b</p>", newText: "<p>c</p>" }] }
      ]),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("hung")), 1500))
    ]);
    expect(result.files).toHaveLength(1);
    expect(await readFile(path.join(root, "index.html"), "utf8")).toContain("<p>c</p>");
    await expect(
      tools.replaceMany("index.html", [{ oldText: "<p>c</p>", newText: "<p>d</p>" }])
    ).resolves.toMatchObject({
      success: true
    });
  });

  it("refuses to commit a cross-file batch whose file changed under the lock", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    await tools.create("index.html", page);
    const file = path.join(root, "index.html");
    await FileLock.acquire(file);
    const pending = tools.replaceManyAcrossFiles([
      { relativePath: "index.html", edits: [{ oldText: "<p>a</p>", newText: "<p>b</p>" }] }
    ]);
    const settled = pending.catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await writeFile(file, page.replace("<p>a</p>", "<p>other</p>"), "utf8");
    FileLock.release(file);
    await settled;
    await expect(pending).rejects.toThrow(/conflict before commit/);
    expect(await readFile(file, "utf8")).toContain("<p>other</p>");
  });

  it("counts a change across distant hunks by the lines that differ, not the span between them", async () => {
    const root = await makeTempDir("mokun-workspace-write-");
    const tools = new WorkspaceWriteTools(root);
    const lines = Array.from({ length: 300 }, (_, i) => `<p>row ${i}</p>`);
    await tools.create("rows.html", `${lines.join("\n")}\n`);
    const result = await tools.replaceMany("rows.html", [
      { oldText: "<p>row 1</p>", newText: "<p>first</p>" },
      { oldText: "<p>row 298</p>", newText: "<p>last</p>" }
    ]);
    expect(result).toMatchObject({ additions: 2, deletions: 2, edits_applied: 2 });
  });
});

describe("WorkspaceWriteTools atomic commit", () => {
  async function executableFile(): Promise<{ root: string; file: string }> {
    const root = await makeTempDir("mokun-workspace-atomic-");
    const file = path.join(root, "run.sh");
    await writeFile(file, "#!/bin/sh\necho old\n", { mode: 0o755 });
    await chmod(file, 0o755);
    return { root, file };
  }

  const commits: Array<[string, (tools: WorkspaceWriteTools, rel: string) => Promise<unknown>]> = [
    ["write", (tools, rel) => tools.write(rel, "#!/bin/sh\necho new\n")],
    ["create", (tools, rel) => tools.create(rel, "#!/bin/sh\necho new\n")],
    ["replace", (tools, rel) => tools.replace(rel, "echo old", "echo new")],
    [
      "replaceMany",
      (tools, rel) => tools.replaceMany(rel, [{ oldText: "echo old", newText: "echo new" }])
    ]
  ];

  it.each(commits)("%s keeps the executable bit and leaves no temp file", async (_name, commit) => {
    const { root, file } = await executableFile();

    await commit(new WorkspaceWriteTools(root), "run.sh");

    expect((await stat(file)).mode & 0o777).toBe(0o755);
    expect(await readFile(file, "utf8")).toContain("echo new");
    expect((await readdir(root)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });

  it.each(commits)(
    "%s updates the target of a symlink and keeps the link",
    async (_name, commit) => {
      const { root, file } = await executableFile();
      await symlink("run.sh", path.join(root, "link.sh"));

      await commit(new WorkspaceWriteTools(root), "link.sh");

      expect((await lstat(path.join(root, "link.sh"))).isSymbolicLink()).toBe(true);
      expect(await readFile(file, "utf8")).toContain("echo new");
    }
  );

  it("checks for an external edit only after the file lock is held", async () => {
    const root = await makeTempDir("mokun-workspace-atomic-");
    const file = path.join(root, "notes.txt");
    await writeFile(file, "seen\n", "utf8");
    const tracker = new ReadStateTracker();
    tracker.record(file, (await stat(file)).mtimeMs, "seen\n");
    const tools = new WorkspaceWriteTools(root, { tracker });
    // Another writer holds the lock, so the agent's write queues behind it.
    await FileLock.acquire(file);
    const pending = tools.write("notes.txt", "agent version\n");
    const outcome = expect(pending).rejects.toThrow(/changed since you last read it/);
    await writeFile(file, "written meanwhile\n", "utf8");
    FileLock.release(file);

    await outcome;
    expect(await readFile(file, "utf8")).toBe("written meanwhile\n");
  });
});
