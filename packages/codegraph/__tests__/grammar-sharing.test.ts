/**
 * The grammars and the WASM runtime are shared with the Mokun runtime: one copy of
 * tree-sitter-wasms and web-tree-sitter in the install, at a pair that loads together
 * (web-tree-sitter 0.27 cannot load the tree-sitter-wasms grammars).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import {
  WASM_GRAMMAR_FILES,
  loadAllGrammars,
  getParser,
  type GrammarLanguage,
} from '../src/extraction/grammars';

const here = path.resolve(__dirname, '..');
const runtimeDir = path.resolve(here, '..', 'runtime');

/** Install directory of a package, found from a file it exports (their `exports` hide package.json). */
function resolvedPackageDir(fromDir: string, name: string): string {
  const req = createRequire(path.join(fromDir, 'package.json'));
  const entry = fs.realpathSync(
    req.resolve(name === 'tree-sitter-wasms' ? 'tree-sitter-wasms/out/tree-sitter-go.wasm' : name)
  );
  let dir = path.dirname(entry);
  while (!fs.existsSync(path.join(dir, 'package.json'))) dir = path.dirname(dir);
  return dir;
}

describe('shared tree-sitter packages', () => {
  it.each(['tree-sitter-wasms', 'web-tree-sitter'])('%s resolves to one copy for fork and runtime', (name) => {
    expect(resolvedPackageDir(here, name)).toBe(resolvedPackageDir(runtimeDir, name));
  });

  it('stays on the web-tree-sitter 0.25 line the grammars load with', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(resolvedPackageDir(here, 'web-tree-sitter'), 'package.json'), 'utf8'));
    expect(pkg.version).toMatch(/^0\.25\./);
  });
});

describe('grammar loading', () => {
  it('loads and parses with every grammar the fork uses', async () => {
    await loadAllGrammars();
    const languages = Object.keys(WASM_GRAMMAR_FILES) as GrammarLanguage[];
    expect(languages.length).toBeGreaterThan(15);
    for (const language of languages) {
      const parser = getParser(language);
      expect(parser, `${language} grammar`).not.toBeNull();
      expect(parser!.parse('x')?.rootNode, `${language} parse`).toBeTruthy();
    }
  });
});
