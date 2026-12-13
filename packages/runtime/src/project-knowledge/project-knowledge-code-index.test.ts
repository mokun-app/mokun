import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { makeTempDir } from "@mokun/core/test-support";

const indexes: ProjectKnowledgeIndex[] = [];

function openIndex(workspaceRoot: string): ProjectKnowledgeIndex {
  const index = new ProjectKnowledgeIndex({
    workspaceRoot,
    dbPath: path.join(workspaceRoot, ".mokun", "test-knowledge.db")
  });
  indexes.push(index);
  return index;
}

afterEach(async () => {
  while (indexes.length > 0) await indexes.pop()?.close();
});

async function workspaceWithSource(): Promise<string> {
  const root = await makeTempDir("mokun-code-index-");
  await mkdir(path.join(root, "src"), { recursive: true });
  await writeFile(
    path.join(root, "src", "budget.ts"),
    [
      'import { clamp } from "./util.js";',
      "",
      "export function resolveRetryBudget(attempts: number): number {",
      "  return clamp(attempts, 1, 5);",
      "}",
      "",
      "export function formatAuditTrail(entries: string[]): string {",
      '  return entries.join("\\n");',
      "}"
    ].join("\n"),
    "utf8"
  );
  return root;
}

describe("project knowledge code indexing", () => {
  it("indexes workspace source and finds a symbol by name", async () => {
    const root = await workspaceWithSource();
    const index = openIndex(root);

    const status = await index.sync([{ path: root, kind: "code" }]);
    expect(status.fileCount).toBeGreaterThan(0);

    const results = await index.search("resolveRetryBudget", 5);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0]?.text).toContain("resolveRetryBudget");
  });

  it("carries the symbol name in the chunk title", async () => {
    const root = await workspaceWithSource();
    const index = openIndex(root);
    await index.sync([{ path: root, kind: "code" }]);

    const results = await index.search("formatAuditTrail", 5);
    const titles = results.map((result) => result.title);
    expect(titles.some((title) => title.includes("›"))).toBe(true);
  });

  it("returns one symbol per chunk rather than the whole file", async () => {
    const root = await workspaceWithSource();
    const index = openIndex(root);
    await index.sync([{ path: root, kind: "code" }]);

    const results = await index.search("resolveRetryBudget", 5);
    const hit = results.find((result) => result.text.includes("resolveRetryBudget"));
    expect(hit).toBeDefined();
    // The retrieved chunk must not drag in the unrelated neighbouring symbol.
    expect(hit?.text).not.toContain("formatAuditTrail");
  });

  it("widens the source_kind CHECK constraint on a pre-existing database", async () => {
    const root = await workspaceWithSource();
    const dbPath = path.join(root, ".mokun", "test-knowledge.db");
    await mkdir(path.dirname(dbPath), { recursive: true });

    // Recreate the schema as it shipped before `code` existed, with a row in
    // it — node:sqlite cannot ALTER a CHECK constraint, so this is the case
    // that would otherwise reject every code insert.
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE project_knowledge_files (
        id TEXT PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        label TEXT NOT NULL,
        source_kind TEXT NOT NULL CHECK(source_kind IN ('document', 'read-only')),
        size_bytes INTEGER NOT NULL,
        mtime_ms REAL NOT NULL,
        content_hash TEXT NOT NULL,
        indexed_at INTEGER NOT NULL,
        error TEXT
      );
      INSERT INTO project_knowledge_files VALUES
        ('id1', '/tmp/legacy.md', 'legacy.md', 'document', 10, 0, 'hash', 1, NULL);
    `);
    await legacy.close();

    const index = openIndex(root);
    const status = await index.sync([{ path: root, kind: "code" }]);

    expect(status.lastError).toBeNull();
    expect(status.chunkCount).toBeGreaterThan(0);
    const results = await index.search("resolveRetryBudget", 5);
    expect(results.length).toBeGreaterThan(0);
  });
});
