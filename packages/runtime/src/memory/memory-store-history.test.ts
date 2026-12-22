import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { makeTempDirSync } from "@mokun/core/test-support";

import { MemoryService } from "./memory-service.js";
import { RecallMemoriesTool } from "./recall-memories-tool.js";
import { formatMemoryNamedDay } from "./memory-record-format.js";
import { MEMORIES_TABLE_BODY } from "./memory-store-schema.js";
import { MEMORY_DB_SCHEMA_VERSION } from "./memory-store-db-init.js";

const WS = "ws-older-build";
const DAY = 24 * 60 * 60 * 1000;

/** A database as a build before the added columns left it, with one live row. */
function olderDatabase(): { dbPath: string; raw: DatabaseSync } {
  const dbPath = join(makeTempDirSync("mokun-mem-added-columns-"), "memories.db");
  const raw = new DatabaseSync(dbPath);
  raw.exec(`PRAGMA user_version = ${MEMORY_DB_SCHEMA_VERSION};`);
  const body = MEMORIES_TABLE_BODY.replace("  valid_from INTEGER,\n", "").replace(
    "  outside_content INTEGER NOT NULL DEFAULT 0,\n",
    ""
  );
  expect(body).not.toContain("valid_from");
  expect(body).not.toContain("outside_content");
  raw.exec(`CREATE TABLE memories ${body};`);
  raw.exec("CREATE VIEW live_memories AS SELECT * FROM memories WHERE state = 'live';");
  return { dbPath, raw };
}

function insertOlderRow(
  raw: DatabaseSync,
  row: { id: string; state?: string; supersedes?: string | null; deletedAt?: number | null }
): void {
  raw
    .prepare(
      "INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence, source, last_validated_at, created_at, session_id_ref, state, supersedes, deleted_at) VALUES (?, ?, 's1', 'fact', 'cache backend', ?, 0.7, 'agent-tool', 1, 1, 's1', ?, ?, ?)"
    )
    .run(
      row.id,
      WS,
      `Invented cache fact of row ${row.id} from an older build.`,
      row.state ?? "live",
      row.supersedes ?? null,
      row.deletedAt ?? null
    );
}

describe("a database from before the added columns", () => {
  it("gains them on open, through the view that already existed, and keeps its rows", () => {
    const { dbPath, raw } = olderDatabase();
    insertOlderRow(raw, { id: "mem_old" });
    raw.close();

    const svc = new MemoryService({ dbPath });

    expect(svc.list({ workspaceHash: WS }).results.map((record) => record.id)).toEqual(["mem_old"]);
    const added = svc.getStore().create({
      workspaceHash: WS,
      sessionId: "s2",
      category: "fact",
      topic: "new row",
      content: "Invented fact from this build.",
      validFrom: new Date(2026, 0, 5).getTime(),
      fromOutsideContent: true
    });
    const read = svc.list({ workspaceHash: WS }).results.find((r) => r.id === added.id);
    expect(read?.validFrom).toBe(new Date(2026, 0, 5).getTime());
    expect(read?.fromOutsideContent).toBe(true);
  });

  it("takes earlier versions out of the history whose successor that build deleted or unlinked", () => {
    const { dbPath, raw } = olderDatabase();
    const recently = Date.now() - 2 * DAY;
    // first -> second -> third, and the user deleted `third` in the older build.
    insertOlderRow(raw, { id: "third", state: "deleted", deletedAt: recently });
    insertOlderRow(raw, {
      id: "second",
      state: "superseded",
      supersedes: "third",
      deletedAt: recently
    });
    insertOlderRow(raw, {
      id: "first",
      state: "superseded",
      supersedes: "second",
      deletedAt: recently
    });
    // A version whose link that build's purge cut.
    insertOlderRow(raw, {
      id: "unlinked",
      state: "superseded",
      supersedes: null,
      deletedAt: recently
    });
    // A version whose successor is live stays history.
    insertOlderRow(raw, { id: "current" });
    insertOlderRow(raw, {
      id: "before",
      state: "superseded",
      supersedes: "current",
      deletedAt: recently
    });
    raw.close();

    const svc = new MemoryService({ dbPath });

    for (const id of ["first", "second", "unlinked"])
      expect(svc.getById(id)?.state).toBe("deleted");
    expect(svc.getById("before")?.state).toBe("superseded");
    const tool = new RecallMemoriesTool({ service: svc, workspaceHash: WS });
    const then = tool.execute({ query: "cache", asOf: formatMemoryNamedDay(Date.now() - 3 * DAY) });
    expect(then.memories?.map((memory) => memory.id).sort()).toEqual(["before", "current"]);
  });
});
