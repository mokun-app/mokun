/**
 * The write-ahead log stays bounded: a left-over log is folded in when the database opens,
 * a checkpoint gives the space back once readers are gone, and a log held by a reader does not
 * make the checkpoint fail.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DatabaseConnection } from '../src/db';
import { WAL_SIZE_LIMIT_BYTES, checkpointWal, healWal } from '../src/db/wal';

let dir: string;
let dbPath: string;

const walSize = (file = dbPath) => fs.statSync(`${file}-wal`).size;

/** Writes `megabytes` of rows through a connection that never checkpoints. */
function growLog(file: string, megabytes: number): DatabaseSync {
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0');
  raw.exec('CREATE TABLE IF NOT EXISTS filler (id INTEGER PRIMARY KEY, body TEXT)');
  const insert = raw.prepare('INSERT INTO filler (body) VALUES (?)');
  const row = 'x'.repeat(100_000);
  for (let i = 0; i < megabytes * 10; i++) insert.run(row);
  return raw;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cg-wal-'));
  dbPath = path.join(dir, 'codegraph.db');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('write-ahead log bounds', () => {
  it('caps the log size a checkpoint leaves behind', () => {
    const conn = DatabaseConnection.initialize(dbPath);
    expect(conn.getDb().pragma('journal_size_limit', { simple: true })).toBe(WAL_SIZE_LIMIT_BYTES);
    conn.close();
  });

  it('folds a log left by an aborted process back in when it exceeds the limit', () => {
    DatabaseConnection.initialize(dbPath).close();
    const writer = growLog(dbPath, 6);
    // What a hard abort leaves: the database file and its log, without the shared-memory index.
    const copy = path.join(dir, 'copy.db');
    fs.copyFileSync(dbPath, copy);
    fs.copyFileSync(`${dbPath}-wal`, `${copy}-wal`);
    writer.close();
    expect(walSize(copy)).toBeGreaterThan(5 * 1024 * 1024);

    const conn = DatabaseConnection.open(copy);
    healWal(conn.getDb(), copy, 1024 * 1024);
    expect(walSize(copy)).toBe(0);
    conn.close();
  });

  it('leaves a small log alone on open', () => {
    const conn = DatabaseConnection.initialize(dbPath);
    conn.getDb().exec('CREATE TABLE t (a)');
    const before = walSize();
    healWal(conn.getDb(), dbPath);
    expect(walSize()).toBe(before);
    conn.close();
  });

  it('truncates the log once readers are gone and still checkpoints while one holds it', () => {
    const conn = DatabaseConnection.initialize(dbPath);
    conn.getDb().exec('CREATE TABLE filler (id INTEGER PRIMARY KEY, body TEXT)');
    conn.getDb().pragma('wal_autocheckpoint = 0');
    const insert = conn.getDb().prepare('INSERT INTO filler (body) VALUES (?)');
    for (let i = 0; i < 30; i++) insert.run('y'.repeat(100_000));
    expect(walSize()).toBeGreaterThan(2 * 1024 * 1024);

    const reader = new DatabaseSync(dbPath, { readOnly: true });
    reader.exec('BEGIN');
    reader.prepare('SELECT count(*) FROM filler').get();
    conn.getDb().pragma('busy_timeout = 100');
    expect(() => checkpointWal(conn.getDb())).not.toThrow();

    reader.exec('COMMIT');
    reader.close();
    checkpointWal(conn.getDb());
    expect(walSize()).toBe(0);
    conn.close();
  });
});
