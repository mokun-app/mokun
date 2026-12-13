import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { takeHeaviestBlockingSection } from "./blocking-sections.js";
import { instrumentSqliteDatabase } from "./sqlite-op-timing.js";

const SLOW_SQL = `WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3000000)
  SELECT count(*) AS n FROM c`;

describe("instrumentSqliteDatabase", () => {
  let previousFlag: string | undefined;

  beforeEach(() => {
    previousFlag = process.env.MOKUN_SESSION_TIMING;
  });

  afterEach(() => {
    if (previousFlag === undefined) delete process.env.MOKUN_SESSION_TIMING;
    else process.env.MOKUN_SESSION_TIMING = previousFlag;
    vi.restoreAllMocks();
  });

  it("leaves the handle untouched when the diagnostic is off", () => {
    delete process.env.MOKUN_SESSION_TIMING;
    const db = new DatabaseSync(":memory:");
    const prepare = db.prepare;
    expect(instrumentSqliteDatabase(db, "test")).toBe(db);
    expect(db.prepare).toBe(prepare);
    db.close();
  });

  it("keeps results correct and logs a slow statement with its SQL", () => {
    process.env.MOKUN_SESSION_TIMING = "1";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = instrumentSqliteDatabase(new DatabaseSync(":memory:"), "test");
    db.exec("CREATE TABLE t (a INTEGER)");
    const insert = db.prepare("INSERT INTO t VALUES (?)");
    insert.run(1);
    insert.run(2);
    expect(
      db
        .prepare("SELECT a FROM t ORDER BY a")
        .all()
        .map((row) => row.a)
    ).toEqual([1, 2]);
    expect(db.prepare("SELECT a FROM t WHERE a = ?").get(2)).toMatchObject({ a: 2 });
    expect([...db.prepare("SELECT a FROM t ORDER BY a").iterate()].length).toBe(2);
    takeHeaviestBlockingSection();

    expect(db.prepare(SLOW_SQL).get()).toMatchObject({ n: 3_000_000 });

    const lines = log.mock.calls.map((call) => String(call[0]));
    const slow = lines.find((line) => line.includes("sqlite.test"));
    expect(slow).toMatch(/^\[session-timing\] sqlite\.test \d+ms sql="WITH RECURSIVE c\(x\) AS /);
    expect(slow).not.toMatch(/\n/);
    expect(takeHeaviestBlockingSection()?.label).toBe("sqlite.test");
    db.close();
  });

  it("does not log fast statements", () => {
    process.env.MOKUN_SESSION_TIMING = "1";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = instrumentSqliteDatabase(new DatabaseSync(":memory:"), "test");
    db.exec("CREATE TABLE t (a INTEGER)");
    expect(log).not.toHaveBeenCalled();
    db.close();
  });
});
