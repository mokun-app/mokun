/**
 * Size budget: the verdict is a pure function of byte counts; the monitor reads
 * `dbstat` only at the first check, on request, and once the live bytes moved
 * by a step.
 */
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  DEFAULT_KNOWLEDGE_BUDGET,
  judgeKnowledgeBudget,
  KnowledgeBudgetMonitor,
  resolveKnowledgeBudget,
  toFolderIndexBudget,
  type MeasuredKnowledgeBytes
} from "./project-knowledge-budget.js";
import type { KnowledgeFamilyBytes } from "./project-knowledge-types.js";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;

function bytes(
  families: Partial<Record<"embeddings" | "chunks" | "wordFts" | "trigram", number>>,
  liveBytes = 100 * MIB
): MeasuredKnowledgeBytes {
  return {
    families: { embeddings: 0, chunks: 0, wordFts: 0, trigram: 0, ...families },
    liveBytes
  };
}

const level = (verdict: ReturnType<typeof judgeKnowledgeBudget>, scope: string) =>
  verdict.entries.find((entry) => entry.scope === scope)?.level;

describe("resolveKnowledgeBudget", () => {
  it("has a warn below the stop for every default", () => {
    for (const limit of Object.values(DEFAULT_KNOWLEDGE_BUDGET)) {
      expect(limit.warnBytes).toBeGreaterThan(0);
      expect(limit.warnBytes).toBeLessThan(limit.stopBytes);
    }
  });

  it("merges an override into the defaults, scope by scope and field by field", () => {
    const resolved = resolveKnowledgeBudget({ trigram: { stopBytes: 512 * MIB } });
    expect(resolved.trigram).toEqual({
      warnBytes: DEFAULT_KNOWLEDGE_BUDGET.trigram.warnBytes,
      stopBytes: 512 * MIB
    });
    expect(resolved.chunks).toEqual(DEFAULT_KNOWLEDGE_BUDGET.chunks);
  });

  it("moves the level that was not given when the two cross", () => {
    expect(resolveKnowledgeBudget({ wordFts: { stopBytes: 100 * MIB } }).wordFts).toEqual({
      warnBytes: 100 * MIB,
      stopBytes: 100 * MIB
    });
    expect(resolveKnowledgeBudget({ wordFts: { warnBytes: 2 * GIB } }).wordFts).toEqual({
      warnBytes: 2 * GIB,
      stopBytes: 2 * GIB
    });
    expect(
      resolveKnowledgeBudget({ wordFts: { warnBytes: 500 * MIB, stopBytes: 400 * MIB } }).wordFts
    ).toEqual({ warnBytes: 400 * MIB, stopBytes: 400 * MIB });
  });

  it("ignores values that are not positive numbers", () => {
    const resolved = resolveKnowledgeBudget({
      embeddings: { warnBytes: -1, stopBytes: Number.NaN },
      total: { warnBytes: 0 }
    });
    expect(resolved.embeddings).toEqual(DEFAULT_KNOWLEDGE_BUDGET.embeddings);
    expect(resolved.total).toEqual(DEFAULT_KNOWLEDGE_BUDGET.total);
  });

  it("layers a pass override over the index-wide one", () => {
    const index = resolveKnowledgeBudget({ chunks: { stopBytes: 2 * GIB } });
    const pass = resolveKnowledgeBudget({ chunks: { warnBytes: 1 * GIB } }, index);
    expect(pass.chunks).toEqual({ warnBytes: 1 * GIB, stopBytes: 2 * GIB });
  });
});

describe("judgeKnowledgeBudget", () => {
  const config = DEFAULT_KNOWLEDGE_BUDGET;

  it("is ok well inside every budget", () => {
    const verdict = judgeKnowledgeBudget(
      config,
      bytes({ embeddings: 200 * MIB, chunks: 90 * MIB })
    );
    expect(verdict.level).toBe("ok");
    expect(verdict.admitNewFiles).toBe(true);
    expect(verdict.pauseVectors).toBe(false);
    expect(verdict.reason).toBeNull();
    expect(verdict.entries.map((entry) => entry.scope)).toEqual([
      "embeddings",
      "chunks",
      "wordFts",
      "trigram",
      "total"
    ]);
  });

  it("only reports a warn", () => {
    const verdict = judgeKnowledgeBudget(config, bytes({ trigram: 300 * MIB }));
    expect(verdict.level).toBe("warn");
    expect(verdict.admitNewFiles).toBe(true);
    expect(verdict.pauseVectors).toBe(false);
    expect(verdict.reason).toBe("index size budget nearly reached (trigram 300 MiB of 384 MiB)");
  });

  it("refuses new files at a lexical stop and says which family", () => {
    const verdict = judgeKnowledgeBudget(config, bytes({ trigram: 390 * MIB }));
    expect(verdict.level).toBe("stop");
    expect(verdict.admitNewFiles).toBe(false);
    expect(verdict.pauseVectors).toBe(false);
    expect(verdict.reason).toBe("index size budget reached (trigram 390 MiB of 384 MiB)");
  });

  it("pauses vectors, not new files, at an embeddings stop", () => {
    const verdict = judgeKnowledgeBudget(config, bytes({ embeddings: 1.6 * GIB }));
    expect(verdict.level).toBe("stop");
    expect(verdict.pauseVectors).toBe(true);
    expect(verdict.admitNewFiles).toBe(true);
    expect(verdict.reason).toBe("index size budget reached (embeddings 1.6 GiB of 1.5 GiB)");
  });

  it("judges the total from the live bytes alone", () => {
    const verdict = judgeKnowledgeBudget(config, { families: null, liveBytes: 3.2 * GIB });
    expect(level(verdict, "total")).toBe("stop");
    expect(level(verdict, "trigram")).toBe("ok");
    expect(verdict.admitNewFiles).toBe(false);
    expect(verdict.pauseVectors).toBe(true);
    expect(verdict.reason).toBe("index size budget reached (total 3.2 GiB of 3 GiB)");
  });

  it("names the stop that refuses files before one that only pauses vectors", () => {
    const verdict = judgeKnowledgeBudget(
      config,
      bytes({ embeddings: 1.9 * GIB, chunks: 1.1 * GIB })
    );
    expect(verdict.admitNewFiles).toBe(false);
    expect(verdict.pauseVectors).toBe(true);
    expect(verdict.reason).toContain("chunks");
  });

  it("hands the progress tracker the leading scope and the threshold it crossed", () => {
    expect(toFolderIndexBudget(judgeKnowledgeBudget(config, bytes({})))).toBeNull();
    expect(
      toFolderIndexBudget(judgeKnowledgeBudget(config, bytes({ wordFts: 300 * MIB })))
    ).toEqual({ level: "warn", scope: "wordFts", bytes: 300 * MIB, limitBytes: 256 * MIB });
    expect(
      toFolderIndexBudget(judgeKnowledgeBudget(config, bytes({ wordFts: 400 * MIB })))
    ).toEqual({ level: "stop", scope: "wordFts", bytes: 400 * MIB, limitBytes: 384 * MIB });
  });
});

describe("KnowledgeBudgetMonitor", () => {
  const opened: DatabaseSync[] = [];
  afterEach(() => {
    while (opened.length) opened.pop()!.close();
  });

  async function openDb(): Promise<DatabaseSync> {
    const dir = await makeTempDir("mokun-budget-");
    const db = new DatabaseSync(path.join(dir, "knowledge.db"));
    db.exec("CREATE TABLE blobs (id INTEGER PRIMARY KEY, body BLOB)");
    opened.push(db);
    return db;
  }

  const grow = (db: DatabaseSync, rows: number) => {
    const insert = db.prepare("INSERT INTO blobs (body) VALUES (?)");
    for (let i = 0; i < rows; i += 1) insert.run(Buffer.alloc(4096, i % 251));
  };

  const fakeReader = (families: Partial<KnowledgeFamilyBytes>) => () => ({
    families: {
      embeddings: 0,
      chunks: 0,
      wordFts: 0,
      trigram: 0,
      files: 0,
      other: 0,
      ...families
    },
    tables: []
  });

  it("reads dbstat at the first check, then only after the live bytes moved by a step", async () => {
    const db = await openDb();
    let reads = 0;
    const monitor = new KnowledgeBudgetMonitor(db, {
      stepBytes: 256 * 1024,
      readFamilies: () => {
        reads += 1;
        return fakeReader({ trigram: 10 * MIB })();
      }
    });

    monitor.check();
    expect(reads).toBe(1);
    for (let i = 0; i < 5; i += 1) monitor.check();
    expect(reads).toBe(1);

    grow(db, 20); // ~80 KiB: under the step
    monitor.check();
    expect(reads).toBe(1);

    grow(db, 100); // ~480 KiB since the read: past the step
    monitor.check();
    expect(reads).toBe(2);
    expect(monitor.familyReads).toBe(2);

    monitor.check();
    expect(reads).toBe(2);
  });

  it("measures on request and when the live bytes shrink by a step", async () => {
    const db = await openDb();
    grow(db, 200);
    let reads = 0;
    const monitor = new KnowledgeBudgetMonitor(db, {
      stepBytes: 256 * 1024,
      readFamilies: () => {
        reads += 1;
        return fakeReader({})();
      }
    });
    monitor.check();
    monitor.check({ measure: true });
    expect(reads).toBe(2);

    db.exec("DELETE FROM blobs WHERE id <= 150");
    monitor.check();
    expect(reads).toBe(3);
  });

  it("lifts a stop once deletions bring the index back under it", async () => {
    const db = await openDb();
    grow(db, 300);
    let trigram = 500 * MIB;
    const monitor = new KnowledgeBudgetMonitor(db, {
      stepBytes: 128 * 1024,
      readFamilies: () => fakeReader({ trigram })()
    });
    expect(monitor.check().admitNewFiles).toBe(false);

    db.exec("DELETE FROM blobs");
    trigram = 10 * MIB;
    expect(monitor.check().admitNewFiles).toBe(true);
  });

  it("applies a pass override without a new measurement and index-wide overrides at construction", async () => {
    const db = await openDb();
    let reads = 0;
    const monitor = new KnowledgeBudgetMonitor(db, {
      budget: { trigram: { stopBytes: 400 * MIB } },
      readFamilies: () => {
        reads += 1;
        return fakeReader({ trigram: 390 * MIB })();
      }
    });
    expect(monitor.check().level).toBe("warn");

    monitor.useOverrides({ trigram: { stopBytes: 300 * MIB } });
    const verdict = monitor.check();
    expect(verdict.admitNewFiles).toBe(false);
    expect(reads).toBe(1);
    expect(monitor.summary()).toBe(verdict);

    monitor.useOverrides(undefined);
    expect(monitor.check().level).toBe("warn");
  });

  describe("a reader that answers later", () => {
    function slowReader(families: Partial<KnowledgeFamilyBytes>) {
      const waiting: Array<() => void> = [];
      let reads = 0;
      const reader = () => {
        reads += 1;
        return new Promise<ReturnType<ReturnType<typeof fakeReader>>>((resolve) => {
          waiting.push(() => resolve(fakeReader(families)()));
        });
      };
      return { reader, answer: () => waiting.shift()?.(), reads: () => reads };
    }

    it("judges with the last answer until the new one arrives, then judges again", async () => {
      const db = await openDb();
      const slow = slowReader({ trigram: 500 * MIB });
      const monitor = new KnowledgeBudgetMonitor(db, { readFamilies: slow.reader });

      expect(monitor.check().admitNewFiles).toBe(true);
      expect(slow.reads()).toBe(1);

      slow.answer();
      await Promise.resolve();
      await Promise.resolve();
      expect(monitor.summary()?.admitNewFiles).toBe(false);
      expect(monitor.check().admitNewFiles).toBe(false);
    });

    it("asks once at a time and measure() waits for a read that starts after the call", async () => {
      const db = await openDb();
      const slow = slowReader({ wordFts: 10 * MIB });
      const monitor = new KnowledgeBudgetMonitor(db, { readFamilies: slow.reader });

      monitor.check();
      monitor.check({ measure: true });
      expect(slow.reads()).toBe(1);

      const measured = monitor.measure();
      slow.answer();
      await new Promise((resolve) => setImmediate(resolve));
      expect(slow.reads()).toBe(2);
      slow.answer();
      const verdict = await measured;
      expect(verdict.entries.find((entry) => entry.scope === "wordFts")?.bytes).toBe(10 * MIB);
      expect(monitor.familyReads).toBe(2);
    });

    it("keeps the last answer when a read fails", async () => {
      const db = await openDb();
      let fail = false;
      const monitor = new KnowledgeBudgetMonitor(db, {
        readFamilies: async () => {
          if (fail) throw new Error("worker exited");
          return fakeReader({ trigram: 500 * MIB })();
        }
      });
      await monitor.measure();
      expect(monitor.check().admitNewFiles).toBe(false);

      fail = true;
      await monitor.measure();
      expect(monitor.check().admitNewFiles).toBe(false);
    });
  });

  it("judges the total alone when this SQLite has no dbstat", async () => {
    const db = await openDb();
    const monitor = new KnowledgeBudgetMonitor(db, { readFamilies: () => null });
    const verdict = monitor.check();
    expect(verdict.level).toBe("ok");
    expect(verdict.entries.find((entry) => entry.scope === "trigram")?.bytes).toBeNull();
    expect(verdict.entries.find((entry) => entry.scope === "total")?.bytes).toBeGreaterThan(0);
  });

  it("returns a verdict instead of throwing when the database cannot be read", async () => {
    const db = await openDb();
    const monitor = new KnowledgeBudgetMonitor(db);
    const healthy = monitor.check();
    db.close();
    opened.pop();
    expect(monitor.check()).toBe(healthy);

    const fresh = new KnowledgeBudgetMonitor(db);
    expect(fresh.check().level).toBe("ok");
  });
});
