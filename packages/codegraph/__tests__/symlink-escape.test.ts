/**
 * A link inside the project that points outside it never gives out the target's content:
 * not to a path check, not to codegraph_node or codegraph_explore.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import CodeGraph from '../src';
import { ToolHandler } from '../src/mcp/tools';
import { validatePathWithinRoot } from '../src/utils';

const SECRET = 'outsideSecretToken_7f3a';

let base: string;
let project: string;
let cg: CodeGraph;

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cg-symlink-')));
  project = path.join(base, 'project');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(project, 'src'), { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'private.ts'), `export const ${SECRET} = 'leaked';\n`);
  fs.writeFileSync(path.join(project, 'src', 'inside.ts'), 'export function insideWork() { return 1; }\n');
  fs.symlinkSync(path.join(outside, 'private.ts'), path.join(project, 'src', 'linked.ts'));
  fs.symlinkSync(path.join(project, 'src', 'inside.ts'), path.join(project, 'src', 'alias.ts'));
  cg = await CodeGraph.init(project, { index: false });
  await cg.indexAll();
});

afterAll(() => {
  cg?.destroy();
  fs.rmSync(base, { recursive: true, force: true });
});

describe('symlinks that leave the project', () => {
  it('fail the path check, while links that stay inside pass', () => {
    expect(validatePathWithinRoot(project, 'src/linked.ts')).toBeNull();
    expect(validatePathWithinRoot(project, 'src/alias.ts')).toBe(path.join(project, 'src', 'alias.ts'));
    expect(validatePathWithinRoot(project, 'src/not-yet.ts')).toBe(path.join(project, 'src', 'not-yet.ts'));
  });

  it('are never read by the MCP tools', async () => {
    const handler = new ToolHandler(cg);
    for (const [tool, args] of [
      ['codegraph_explore', { query: `${SECRET} private` }],
      ['codegraph_node', { symbol: SECRET, includeCode: true }],
      ['codegraph_explore', { query: 'insideWork' }],
    ] as const) {
      const result = await handler.execute(tool, { ...args });
      const text = result.content.map((part) => part.text).join('\n');
      expect(text, `${tool} ${JSON.stringify(args)}`).not.toContain("'leaked'");
    }
  });
});
