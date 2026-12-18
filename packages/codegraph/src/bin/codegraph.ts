#!/usr/bin/env node
/**
 * CodeGraph CLI
 *
 *   codegraph init [path]          Initialize CodeGraph in a project and build the index
 *   codegraph index [path]         Re-index the project (-f clears first, -q suppresses output)
 *   codegraph sync [path]          Sync changes since the last index (-q suppresses output)
 *   codegraph status [path]        Show index status (-j for JSON)
 *   codegraph explore <question>   The MCP codegraph_explore answer: source of the relevant symbols
 *   codegraph node <symbol>        The MCP codegraph_node answer: one symbol with its code
 *   codegraph query <search>       Search for symbols (-k kind, -l limit, -j JSON)
 *   codegraph callers <symbol>     Find what calls a function/method (-l limit, -j JSON)
 *   codegraph callees <symbol>     Find what a function/method calls (-l limit, -j JSON)
 *   codegraph impact <symbol>      Analyze what is affected by changing a symbol (-d depth, -j JSON)
 *   codegraph serve --mcp [-p path] [--no-watch]
 *                                  Serve the MCP tools over stdio
 *
 * Query commands take `-p <path>`; the nearest initialized parent directory is used.
 */

import * as fs from 'fs';
import * as path from 'path';
import { parseArgs } from 'util';
import { isInitialized } from '../directory';
import { validateProjectPath } from '../utils';
import { detectWorktreeIndexMismatch, worktreeMismatchWarning } from '../sync/worktree';
import type CodeGraphType from '../index';
import type { NodeKind } from '../types';

const HELP = `Usage: codegraph <command> [options]

Commands:
  init [path]            Initialize CodeGraph in a project and build the index
  index [path]           Re-index the project (-f force, -q quiet, -v verbose)
  sync [path]            Sync changes since the last index (-q quiet)
  status [path]          Show index status (-j JSON)
  explore <question>     The MCP codegraph_explore answer (-p path)
  node <symbol>          The MCP codegraph_node answer (-p path)
  query <search>         Search for symbols (-p path, -k kind, -l limit, -j JSON)
  callers <symbol>       Find what calls a symbol (-p path, -l limit, -j JSON)
  callees <symbol>       Find what a symbol calls (-p path, -l limit, -j JSON)
  impact <symbol>        What changing a symbol affects (-p path, -d depth, -j JSON)
  serve --mcp            Serve the MCP tools over stdio (-p path, --no-watch)
`;

type Opts = {
  path?: string; force?: boolean; quiet?: boolean; verbose?: boolean; json?: boolean;
  kind?: string; limit?: string; depth?: string; mcp?: boolean; 'no-watch'?: boolean;
};

type IndexResult = {
  success: boolean; filesIndexed: number; filesErrored: number; nodesCreated: number;
  edgesCreated: number; durationMs: number;
  errors: Array<{ message: string; filePath?: string; severity: string; code?: string }>;
};

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The given path, or the nearest parent holding an initialized index, or the path itself. */
function resolveProjectPath(pathArg?: string): string {
  const start = path.resolve(pathArg || process.cwd());
  for (let current = start; ; current = path.dirname(current)) {
    if (isInitialized(current)) return current;
    if (path.dirname(current) === current) return start;
  }
}

/** Refuses system and credential folders as a project, however the path is spelled. */
function assertProjectPath(projectPath: string): void {
  const problem = validateProjectPath(projectPath);
  if (problem) fail(problem);
}

async function openProject(pathArg: string | undefined): Promise<CodeGraphType> {
  const projectPath = resolveProjectPath(pathArg);
  assertProjectPath(projectPath);
  if (!isInitialized(projectPath)) fail(`CodeGraph not initialized in ${projectPath}`);
  const { default: CodeGraph } = await import('../index');
  return CodeGraph.open(projectPath);
}

function verboseProgress(): (p: { phase: string; current: number; total: number; currentFile?: string }) => void {
  const started = Date.now();
  let lastPhase = '';
  let lastPct = -1;
  return (progress) => {
    const elapsed = ((Date.now() - started) / 1000).toFixed(1);
    if (progress.phase !== lastPhase) {
      lastPhase = progress.phase;
      lastPct = -1;
      console.log(`[${elapsed}s] Phase: ${progress.phase}`);
    }
    if (progress.total <= 0) return;
    const pct = Math.floor((progress.current / progress.total) * 100);
    if (pct >= lastPct + 5 || progress.current === progress.total) {
      lastPct = pct;
      console.log(`[${elapsed}s]   ${progress.current}/${progress.total} (${pct}%)`);
    }
  };
}

function writeErrorLog(projectPath: string, errors: IndexResult['errors']): void {
  const logPath = path.join(projectPath, '.codegraph', 'errors.log');
  const failures = errors.filter((e) => e.severity === 'error');
  if (failures.length === 0) {
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);
    return;
  }
  const lines = [`CodeGraph Error Log - ${new Date().toISOString()}`, `${failures.length} errors`, ''];
  for (const err of failures) lines.push(err.filePath ? `${err.filePath}: ${err.message}` : err.message);
  fs.writeFileSync(logPath, lines.join('\n') + '\n');
}

function reportIndex(result: IndexResult, projectPath: string, quiet: boolean): void {
  writeErrorLog(projectPath, result.errors);
  if (quiet) return;
  if (result.filesIndexed === 0 && result.filesErrored === 0) {
    console.log('No files found to index');
    return;
  }
  const failed = result.filesErrored > 0 ? ` (${result.filesErrored} could not be parsed, see .codegraph/errors.log)` : '';
  console.log(`Indexed ${result.filesIndexed} files${failed}`);
  console.log(`${result.nodesCreated} nodes, ${result.edgesCreated} edges in ${(result.durationMs / 1000).toFixed(1)}s`);
}

async function runIndexing(cg: CodeGraphType, projectPath: string, opts: Opts): Promise<void> {
  const result: IndexResult = await cg.indexAll(
    opts.verbose ? { onProgress: verboseProgress(), verbose: true } : {}
  );
  reportIndex(result, projectPath, !!opts.quiet);
  if (!result.success) process.exit(1);
}

async function cmdInit(pathArg: string | undefined, opts: Opts): Promise<void> {
  const projectPath = path.resolve(pathArg || process.cwd());
  assertProjectPath(projectPath);
  if (isInitialized(projectPath)) {
    console.log(`Already initialized in ${projectPath}; use "codegraph index" or "codegraph sync"`);
    return;
  }
  const { default: CodeGraph } = await import('../index');
  const cg = await CodeGraph.init(projectPath, { index: false });
  await runIndexing(cg, projectPath, opts);
  cg.destroy();
}

async function cmdIndex(pathArg: string | undefined, opts: Opts): Promise<void> {
  const projectPath = resolveProjectPath(pathArg);
  const cg = await openProject(pathArg);
  if (cg.isReadOnly()) return cg.destroy();
  if (opts.force) cg.clear();
  await runIndexing(cg, projectPath, opts);
  cg.destroy();
}

async function cmdSync(pathArg: string | undefined, opts: Opts): Promise<void> {
  const cg = await openProject(pathArg);
  if (cg.isReadOnly()) return cg.destroy();
  const result = await cg.sync();
  if (!opts.quiet) {
    const changes = result.filesAdded + result.filesModified + result.filesRemoved;
    console.log(changes === 0 ? 'Already up to date' : `Synced ${changes} changed files (${result.nodesUpdated} nodes)`);
  }
  cg.destroy();
}

async function cmdStatus(pathArg: string | undefined, opts: Opts): Promise<void> {
  const projectPath = resolveProjectPath(pathArg);
  if (!isInitialized(projectPath)) {
    if (opts.json) console.log(JSON.stringify({ initialized: false, projectPath }));
    else console.log(`Not initialized in ${projectPath}; run "codegraph init"`);
    return;
  }
  const mismatch = detectWorktreeIndexMismatch(path.resolve(pathArg || process.cwd()), projectPath);
  const cg = await openProject(pathArg);
  const stats = cg.getStats();
  const changes = cg.getChangedFiles();
  const journalMode = cg.getJournalMode();
  const pending = { added: changes.added.length, modified: changes.modified.length, removed: changes.removed.length };
  if (opts.json) {
    console.log(JSON.stringify({
      initialized: true, projectPath, fileCount: stats.fileCount, nodeCount: stats.nodeCount,
      edgeCount: stats.edgeCount, dbSizeBytes: stats.dbSizeBytes, backend: cg.getBackend(), journalMode,
      nodesByKind: stats.nodesByKind,
      languages: Object.entries(stats.filesByLanguage).filter(([, n]) => n > 0).map(([lang]) => lang),
      pendingChanges: pending,
      worktreeMismatch: mismatch ? { worktreeRoot: mismatch.worktreeRoot, indexRoot: mismatch.indexRoot } : null,
    }));
  } else {
    console.log(`Project:  ${projectPath}`);
    if (mismatch) console.log(`Warning:  ${worktreeMismatchWarning(mismatch)}`);
    console.log(`Files:    ${stats.fileCount}`);
    console.log(`Nodes:    ${stats.nodeCount}`);
    console.log(`Edges:    ${stats.edgeCount}`);
    console.log(`DB size:  ${(stats.dbSizeBytes / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Journal:  ${journalMode || 'unknown'}`);
    for (const [kind, count] of Object.entries(stats.nodesByKind).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])) {
      console.log(`  ${kind.padEnd(15)} ${count}`);
    }
    const total = pending.added + pending.modified + pending.removed;
    console.log(total === 0 ? 'Index is up to date' : `Pending: ${pending.added} added, ${pending.modified} modified, ${pending.removed} removed (run "codegraph sync")`);
  }
  cg.destroy();
}

type Located = { name: string; kind: string; filePath: string; startLine?: number };

/** Symbols named exactly `symbol` among the matches; the top match when none is exact. */
function exactMatches(cg: CodeGraphType, symbol: string): string[] {
  const matches = cg.searchNodes(symbol, { limit: 50 });
  const exact = matches.filter((m) =>
    m.node.name === symbol || m.node.name.endsWith(`.${symbol}`) || m.node.name.endsWith(`::${symbol}`));
  return (exact.length > 0 ? exact : matches.slice(0, 1)).map((m) => m.node.id);
}

function printLocated(title: string, json: boolean, key: string, symbol: string, items: Located[]): void {
  if (json) {
    console.log(JSON.stringify({ symbol, [key]: items }, null, 2));
    return;
  }
  console.log(items.length === 0 ? `No ${key} found for "${symbol}"` : `${title} "${symbol}" (${items.length}):`);
  for (const item of items) {
    console.log(`  ${item.kind.padEnd(12)}${item.name}  ${item.filePath}${item.startLine ? `:${item.startLine}` : ''}`);
  }
}

async function cmdRelated(kind: 'callers' | 'callees', symbol: string, opts: Opts): Promise<void> {
  const cg = await openProject(opts.path);
  const ids = exactMatches(cg, symbol);
  if (ids.length === 0) {
    console.log(`Symbol "${symbol}" not found`);
    cg.destroy();
    return;
  }
  const seen = new Set<string>();
  const items: Located[] = [];
  for (const id of ids) {
    for (const c of kind === 'callers' ? cg.getCallers(id) : cg.getCallees(id)) {
      if (seen.has(c.node.id)) continue;
      seen.add(c.node.id);
      items.push({ name: c.node.name, kind: c.node.kind, filePath: c.node.filePath, startLine: c.node.startLine });
    }
  }
  const limit = parseInt(opts.limit || '20', 10);
  printLocated(kind === 'callers' ? 'Callers of' : 'Callees of', !!opts.json, kind, symbol, items.slice(0, limit));
  cg.destroy();
}

async function cmdImpact(symbol: string, opts: Opts): Promise<void> {
  const cg = await openProject(opts.path);
  const ids = exactMatches(cg, symbol);
  if (ids.length === 0) {
    console.log(`Symbol "${symbol}" not found`);
    cg.destroy();
    return;
  }
  const depth = Math.min(Math.max(parseInt(opts.depth || '2', 10), 1), 10);
  const nodes = new Map<string, Located>();
  const edges = new Set<string>();
  for (const id of ids) {
    const impact = cg.getImpactRadius(id, depth);
    for (const [nodeId, n] of impact.nodes) nodes.set(nodeId, { name: n.name, kind: n.kind, filePath: n.filePath, startLine: n.startLine });
    for (const e of impact.edges) edges.add(`${e.source}->${e.target}:${e.kind}`);
  }
  if (opts.json) {
    console.log(JSON.stringify({ symbol, depth, nodeCount: nodes.size, edgeCount: edges.size, affected: [...nodes.values()] }, null, 2));
  } else {
    printLocated('Affected by changing', false, 'affected symbols', symbol, [...nodes.values()]);
  }
  cg.destroy();
}

async function cmdQuery(search: string, opts: Opts): Promise<void> {
  const cg = await openProject(opts.path);
  const { isGeneratedFile } = await import('../extraction/generated-detection');
  const found = cg.searchNodes(search, {
    limit: parseInt(opts.limit || '10', 10),
    kinds: opts.kind ? [opts.kind as NodeKind] : undefined,
  });
  // Hand-written implementations before generated scaffolding that shares a name.
  const results = [...found].sort((a, b) =>
    Number(isGeneratedFile(a.node.filePath)) - Number(isGeneratedFile(b.node.filePath)));
  if (opts.json) {
    console.log(JSON.stringify(results, null, 2));
  } else if (results.length === 0) {
    console.log(`No results found for "${search}"`);
  } else {
    for (const { node, score } of results) {
      console.log(`${node.kind.padEnd(12)}${node.name} (${(score * 100).toFixed(0)}%)  ${node.filePath}:${node.startLine}`);
      if (node.signature) console.log(`  ${node.signature}`);
    }
  }
  cg.destroy();
}

/** Runs one MCP tool in-process, so the CLI and the MCP server answer the same. */
async function cmdTool(tool: string, args: Record<string, unknown>, opts: Opts): Promise<void> {
  const cg = await openProject(opts.path);
  const { ToolHandler } = await import('../mcp/tools');
  const result = await new ToolHandler(cg).execute(tool, args);
  console.log(result.content.map((part) => part.text).join('\n'));
  cg.destroy();
  if (result.isError) process.exit(1);
}

async function cmdServe(opts: Opts): Promise<void> {
  if (!opts.mcp) fail('serve needs --mcp');
  if (opts['no-watch']) process.env.CODEGRAPH_NO_WATCH = '1';
  const projectPath = opts.path ? resolveProjectPath(opts.path) : undefined;
  if (projectPath) assertProjectPath(projectPath);
  const { MCPServer } = await import('../mcp/index');
  await new MCPServer(projectPath).start();
}

process.on('uncaughtException', (error) => {
  console.error('[CodeGraph] Uncaught exception:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('[CodeGraph] Unhandled rejection:', reason);
});

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      path: { type: 'string', short: 'p' }, force: { type: 'boolean', short: 'f' },
      quiet: { type: 'boolean', short: 'q' }, verbose: { type: 'boolean', short: 'v' },
      json: { type: 'boolean', short: 'j' }, kind: { type: 'string', short: 'k' },
      limit: { type: 'string', short: 'l' }, depth: { type: 'string', short: 'd' },
      mcp: { type: 'boolean' }, 'no-watch': { type: 'boolean' },
    },
  });
  const [command, arg] = positionals;
  const opts: Opts = values;
  const needArg = (what: string): string => arg ?? fail(`${command} needs ${what}`);
  switch (command) {
    case 'init': return cmdInit(arg, opts);
    case 'index': return cmdIndex(arg, opts);
    case 'sync': return cmdSync(arg, opts);
    case 'status': return cmdStatus(arg, opts);
    case 'explore': return cmdTool('codegraph_explore', { query: needArg('a question') }, opts);
    case 'node': return cmdTool('codegraph_node', { symbol: needArg('a symbol') }, opts);
    case 'query': return cmdQuery(needArg('a search term'), opts);
    case 'callers': return cmdRelated('callers', needArg('a symbol'), opts);
    case 'callees': return cmdRelated('callees', needArg('a symbol'), opts);
    case 'impact': return cmdImpact(needArg('a symbol'), opts);
    case 'serve': return cmdServe(opts);
    default:
      process.stdout.write(HELP);
      if (command) process.exit(1);
  }
}

main().catch((err) => fail(errorMessage(err)));
