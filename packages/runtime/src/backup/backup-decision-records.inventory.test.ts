/**
 * Every trust / seal / accepted-decision store the runtime defines is a file a
 * backup must never restore (a crafted archive would pre-approve it).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import {
  DECISION_RECORD_FILES,
  isDecisionRecordPath,
  shouldSkipBackupExport
} from "./backup-include.js";
import { importMokunBackup } from "./mokun-backup.js";

const SRC = path.resolve(import.meta.dirname, "..");
const DECISION_NAME = /^[a-z0-9-]*(trust|seal|accepted|allowed-tools|consent)[a-z0-9-]*\.json$/;
const cleanup: string[] = [];

afterEach(async () => {
  await Promise.all(cleanup.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function productSources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".ts") && !/\.test\.ts$/.test(e.name))
    .map((e) => path.join(e.parentPath, e.name));
}

describe("decision record inventory", () => {
  it("lists every trust / seal / accepted store the runtime names", () => {
    const found = new Set<string>();
    for (const file of productSources(SRC)) {
      for (const match of readFileSync(file, "utf8").matchAll(/["'`]([a-z0-9-]+\.json)["'`]/g)) {
        if (DECISION_NAME.test(match[1]!)) found.add(match[1]!);
      }
    }
    expect(found.size).toBeGreaterThanOrEqual(DECISION_RECORD_FILES.length);
    const missing = [...found].filter((name) => !DECISION_RECORD_FILES.includes(name));
    expect(missing).toEqual([]);
  });

  it("never exports a decision record", () => {
    for (const name of DECISION_RECORD_FILES) {
      expect(isDecisionRecordPath(name)).toBe(true);
      expect(shouldSkipBackupExport(name)).toBe(true);
    }
  });
});

describe("crafted archive", () => {
  const FILES: Record<string, string> = {
    "mcp.json": '{"servers":[]}',
    "permissions.json": '{"allow":[]}',
    ...Object.fromEntries(DECISION_RECORD_FILES.map((name) => [name, "{}"]))
  };

  async function craft(): Promise<{ zip: string; configDir: string }> {
    const base = await makeTempDir("mokun-decisions-");
    cleanup.push(base);
    const src = path.join(base, "src");
    mkdirSync(src);
    const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
    const manifest = {
      schemaVersion: 2,
      createdAt: "2026-01-01T00:00:00Z",
      includeLogs: false,
      includeTraces: false,
      includeLsp: false,
      redaction: "exact",
      files: Object.fromEntries(
        Object.entries(FILES).map(([n, t]) => [n, { sha256: sha(t), bytes: Buffer.byteLength(t) }])
      )
    };
    writeFileSync(path.join(src, "mokun-backup.json"), JSON.stringify(manifest));
    for (const [n, t] of Object.entries(FILES)) writeFileSync(path.join(src, n), t);
    const zip = path.join(base, "a.zip");
    execFileSync("zip", ["-q", zip, ...Object.keys(manifest.files), "mokun-backup.json"], {
      cwd: src
    });
    return { zip, configDir: path.join(base, "cfg") };
  }

  for (const mode of ["merge", "replace"] as const) {
    it(`restores no decision file in ${mode} mode and reports it`, async () => {
      const { zip, configDir } = await craft();
      const result = await importMokunBackup({ configDir, archivePath: zip, mode });
      for (const name of DECISION_RECORD_FILES) {
        expect(existsSync(path.join(configDir, name))).toBe(false);
      }
      expect([...result.skippedDecisions].sort()).toEqual([...DECISION_RECORD_FILES].sort());
      expect(result.restoredConsentConfig.sort()).toEqual(["mcp.json", "permissions.json"]);
      expect(existsSync(path.join(configDir, "mcp.json"))).toBe(true);
    });
  }
});
