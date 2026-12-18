/**
 * Spring configuration keys are indexed, their values are not: no tool returns the line
 * of `application.properties` or `application.yml` that holds a password.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import CodeGraph from '../src';
import { ToolHandler } from '../src/mcp/tools';

const PASSWORD = 'hunter2-not-a-real-password';
const TOKEN = 'tok_invented_0123456789';

let root: string;
let cg: CodeGraph;

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cg-config-')));
  fs.mkdirSync(path.join(root, 'src/main/resources'), { recursive: true });
  fs.mkdirSync(path.join(root, 'src/main/java/demo'), { recursive: true });
  fs.writeFileSync(path.join(root, 'pom.xml'), '<project><parent><artifactId>spring-boot-starter-parent</artifactId></parent></project>\n');
  fs.writeFileSync(path.join(root, 'src/main/resources/application.properties'), `app.datasource.password=${PASSWORD}\n`);
  fs.writeFileSync(path.join(root, 'src/main/resources/application.yml'), `app:\n  api:\n    token: ${TOKEN}\n`);
  fs.writeFileSync(
    path.join(root, 'src/main/java/demo/Settings.java'),
    'package demo;\n@SpringBootApplication\npublic class Settings {\n  @Value("${app.datasource.password}")\n  private String password;\n  @Value("${app.api.token}")\n  private String token;\n}\n'
  );
  cg = await CodeGraph.init(root, { index: false });
  await cg.indexAll();
});

afterAll(() => {
  cg?.destroy();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('Spring configuration values', () => {
  it('index the keys', () => {
    const keys = cg.searchNodes('password', { limit: 20 }).map((r) => r.node.qualifiedName);
    expect(keys).toContain('app.datasource.password');
  });

  it('never reach a tool answer', async () => {
    const handler = new ToolHandler(cg);
    for (const [tool, args] of [
      ['codegraph_explore', { query: 'app.datasource.password application.properties' }],
      ['codegraph_explore', { query: 'Settings password token' }],
      ['codegraph_node', { symbol: 'password', includeCode: true }],
      ['codegraph_node', { symbol: 'token', includeCode: true }],
      ['codegraph_search', { query: 'token' }],
    ] as const) {
      const text = (await handler.execute(tool, { ...args })).content.map((part) => part.text).join('\n');
      expect(text, `${tool} ${JSON.stringify(args)}`).not.toContain(PASSWORD);
      expect(text, `${tool} ${JSON.stringify(args)}`).not.toContain(TOKEN);
    }
  });
});
