/**
 * A database written by a newer CodeGraph is read, never written: queries answer, and index,
 * sync, the watcher and the CLI leave the file byte-identical.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import CodeGraph from '../src';
import { CURRENT_SCHEMA_VERSION } from '../src/db/migrations';

const BIN = path.resolve(__dirname, '../dist/bin/codegraph.js');
let root: string;
let dbFile: string;

const fingerprint = () => ({
  hash: createHash('sha256').update(fs.readFileSync(dbFile)).digest('hex'),
  mtime: fs.statSync(dbFile).mtimeMs,
});

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cg-newer-')));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'export function alphaWork() { return 1; }\n');
  const cg = await CodeGraph.init(root, { index: false });
  await cg.indexAll();
  cg.destroy();
  dbFile = path.join(root, '.codegraph', 'codegraph.db');
  const raw = new DatabaseSync(dbFile);
  raw.prepare('INSERT INTO schema_versions (version, applied_at, description) VALUES (?, ?, ?)').run(
    CURRENT_SCHEMA_VERSION + 13,
    Date.now(),
    'written by a newer CodeGraph'
  );
  raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  raw.close();
  // A change the index has not seen yet, so a sync would have work to do.
  fs.writeFileSync(path.join(root, 'src', 'b.ts'), 'export function betaWork() { return 2; }\n');
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('database from a newer CodeGraph', () => {
  it('answers queries and refuses to write', async () => {
    const before = fingerprint();
    const cg = await CodeGraph.open(root);
    expect(cg.isReadOnly()).toBe(true);
    expect(cg.searchNodes('alphaWork', { limit: 5 }).length).toBeGreaterThan(0);
    expect((await cg.indexAll()).success).toBe(true);
    expect((await cg.sync()).filesChecked).toBe(0);
    expect(cg.watch()).toBe(false);
    cg.clear();
    expect(cg.searchNodes('betaWork', { limit: 5 })).toEqual([]);
    expect(cg.searchNodes('alphaWork', { limit: 5 }).length).toBeGreaterThan(0);
    cg.destroy();
    expect(fingerprint()).toEqual(before);
  });

  it('is left byte-identical by the CLI, with one stderr line and no failure', () => {
    const before = fingerprint();
    for (const args of [['index', root, '-q'], ['sync', root, '-q'], ['index', root, '-f'], ['status', root]]) {
      const run = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
      expect(run.status, args.join(' ')).toBe(0);
      expect(run.stderr.match(/newer CodeGraph/g)?.length, args.join(' ')).toBe(1);
    }
    expect(fingerprint()).toEqual(before);
  });

  it('leaves the schema-4 path writable', async () => {
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cg-current-')));
    try {
      fs.writeFileSync(path.join(other, 'c.ts'), 'export const gamma = 3;\n');
      const cg = await CodeGraph.init(other, { index: false });
      await cg.indexAll();
      cg.destroy();
      const again = await CodeGraph.open(other);
      expect(again.isReadOnly()).toBe(false);
      expect(again.searchNodes('gamma', { limit: 5 }).length).toBeGreaterThan(0);
      again.destroy();
    } finally {
      fs.rmSync(other, { recursive: true, force: true });
    }
  });
});
