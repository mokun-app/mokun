/**
 * What Mokun depends on stays what CodeGraph 0.9.9 delivered: the MCP tool list and input
 * schemas, the codegraph_explore answers on a fixture repo, and the SQLite columns the
 * runtime's repo-context map reads. `fixtures/contract-0.9.9.json` was recorded from the
 * released 0.9.9 package on `fixtures/contract-repo`; a deliberate departure is stated here
 * in the test, the recording stays as it was.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn, spawnSync } from 'child_process';
import { DatabaseSync } from 'node:sqlite';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const BIN = path.resolve(__dirname, '../dist/bin/codegraph.js');
const FIXTURES = path.resolve(__dirname, 'fixtures');
const golden = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'contract-0.9.9.json'), 'utf8'));

// 0.9.9 ends the explore description with the project's call budget and file count. A host
// pins the declared text, so it is left out here and everything else must match exactly.
const PER_PROJECT_SENTENCE = ' Budget: make at most 1 calls for this project (4 files indexed).';
const declaredTools = golden.tools.map((tool: { description: string }) => ({
  ...tool,
  description: tool.description.replace(PER_PROJECT_SENTENCE, ''),
}));

let root: string;
let session: Awaited<ReturnType<typeof startSession>>;

function run(args: string[]): void {
  const result = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`codegraph ${args.join(' ')}: ${result.stderr}`);
}

async function startSession(projectRoot: string) {
  const child = spawn(process.execPath, [BIN, 'serve', '--mcp', '-p', projectRoot], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const waiting = new Map<number, (message: any) => void>();
  let buffer = '';
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (line.trim()) {
        const message = JSON.parse(line);
        if (message.id !== undefined) waiting.get(message.id)?.(message);
      }
    }
  });
  let id = 0;
  const rpc = (method: string, params: unknown) =>
    new Promise<any>((resolve) => {
      const n = ++id;
      waiting.set(n, resolve);
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
    });
  const init = await rpc('initialize', {
    protocolVersion: '2025-11-25',
    capabilities: {},
    clientInfo: { name: 'contract', version: '0' },
  });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  return { init, rpc, stop: () => child.kill() };
}

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cg-contract-')));
  fs.cpSync(path.join(FIXTURES, 'contract-repo'), root, { recursive: true });
  run(['init', root, '-q']);
  session = await startSession(root);
  await new Promise((resolve) => setTimeout(resolve, 3000));
}, 60_000);

afterAll(() => {
  session?.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('MCP contract', () => {
  it('lists the same tools with the same input schemas', async () => {
    const listed = await session.rpc('tools/list', {});
    expect(listed.result.tools).toEqual(declaredTools);
  });

  it('keeps the server name and instructions size', () => {
    expect(session.init.result.serverInfo.name).toBe(golden.serverInfo.name);
    expect(session.init.result.instructions.length).toBe(golden.instructionsLength);
  });

  it.each(golden.explore.map((e: any) => [e.query, e.result]))('answers codegraph_explore "%s" as 0.9.9 did', async (query, expected) => {
    const answer = await session.rpc('tools/call', { name: 'codegraph_explore', arguments: { query } });
    const normalized = JSON.parse(JSON.stringify(answer).split(root).join('<ROOT>'));
    expect(normalized).toEqual({ ...expected, id: normalized.id });
  });
});

describe('database contract', () => {
  it('keeps schema version 4 and the columns the runtime reads', () => {
    const db = new DatabaseSync(path.join(root, '.codegraph', 'codegraph.db'), { readOnly: true });
    try {
      const version = db.prepare('SELECT MAX(version) AS version FROM schema_versions').get() as { version: number };
      expect(version.version).toBe(4);
      const files = db.prepare('SELECT DISTINCT file_path FROM nodes WHERE file_path > ? ORDER BY file_path LIMIT 10').all('') as any[];
      expect(files.map((r) => r.file_path)).toContain('src/orders.ts');
      const nodes = db.prepare('SELECT rowid AS rid, id, file_path FROM nodes WHERE rowid > ? ORDER BY rowid LIMIT 5').all(0);
      expect(nodes.length).toBeGreaterThan(0);
      const edges = db
        .prepare('SELECT rowid AS rid, source, target, kind FROM edges WHERE rowid > ? AND +kind IN (?, ?) ORDER BY rowid LIMIT 5')
        .all(0, 'calls', 'imports');
      expect(edges.length).toBeGreaterThan(0);
      const symbols = db
        .prepare(
          `SELECT file_path, name, start_line, kind, (CASE WHEN is_exported = 1 THEN 2.0 ELSE 1.0 END) AS export_boost
           FROM nodes WHERE kind NOT IN ('file', 'parameter', 'import') ORDER BY file_path, start_line LIMIT 5000`
        )
        .all() as any[];
      expect(symbols.some((r) => r.name === 'OrderService' && r.export_boost === 2)).toBe(true);
    } finally {
      db.close();
    }
  });
});
