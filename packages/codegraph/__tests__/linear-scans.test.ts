/**
 * Scans over indexed source must stay linear on adversarial input: a file
 * of repeated openings without closings, or long runs between delimiters.
 * Each timing case is sized so the backtracking regex it replaces needs
 * seconds or more; the linear scan needs milliseconds.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { extractFromSource } from '../src/extraction';
import { initGrammars, loadAllGrammars } from '../src/extraction/grammars';
import { blockLineRanges, findMarkupBlocks } from '../src/extraction/markup-blocks';
import { withoutTypeArguments } from '../src/resolution/name-matcher';
import { drupalResolver } from '../src/resolution/frameworks/drupal';
import { vaporResolver } from '../src/resolution/frameworks/swift';
import { extractSearchTerms } from '../src/search/query-utils';
import { trimTrailing } from '../src/utils';

/** Generous bound for a linear scan of the inputs below, even on a slow CI runner. */
const LINEAR_BUDGET_MS = 1000;

function timed<T>(run: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = run();
  return { value, ms: performance.now() - start };
}

beforeAll(async () => {
  await initGrammars();
  await loadAllGrammars();
});

describe('findMarkupBlocks', () => {
  it('finds script and style blocks with attributes and content', () => {
    const source = '<script lang="ts">\nlet a = 1;\n</script>\n<p>x</p>\n<style>\np {}\n</style>\n';
    const blocks = findMarkupBlocks(source, ['script', 'style']);
    expect(blocks.map((b) => [b.tag, b.attrs, b.content])).toEqual([
      ['script', ' lang="ts"', '\nlet a = 1;\n'],
      ['style', '', '\np {}\n'],
    ]);
    expect(blockLineRanges(source, blocks)).toEqual([
      [0, 2],
      [4, 6],
    ]);
  });

  it('matches any case and closing tags with white space before `>`', () => {
    const blocks = findMarkupBlocks('<SCRIPT>a</script >b<script>c</SCRIPT\n>', ['script']);
    expect(blocks.map((b) => b.content)).toEqual(['a', 'c']);
  });

  it('skips names that are only a prefix of the element name', () => {
    expect(findMarkupBlocks('<scripts>a</script>', ['script'])).toEqual([]);
  });

  it('keeps finding other elements after one that never closes', () => {
    const blocks = findMarkupBlocks('<script>never closed <style>s</style>', ['script', 'style']);
    expect(blocks.map((b) => [b.tag, b.content])).toEqual([['style', 's']]);
  });

  it('is linear on repeated unclosed openings', () => {
    const { value, ms } = timed(() => findMarkupBlocks('<script\t'.repeat(400_000), ['script', 'style']));
    expect(value).toEqual([]);
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('component extraction', () => {
  it('reads template calls outside script blocks of a Svelte file', () => {
    const source = '<script>\nconst x = 1;\n</script>\n<div class={cn(base)}>{format(x)}</div>\n';
    const names = extractFromSource('App.svelte', source).unresolvedReferences.map((r) => r.referenceName);
    expect(names).toEqual(expect.arrayContaining(['cn', 'format']));
  });

  it('extracts a Svelte file of repeated `{"` and `<style` openings in linear time', () => {
    const source = `${'{"'.repeat(200_000)}\n${'<style\t'.repeat(200_000)}`;
    const { ms } = timed(() => extractFromSource('Bad.svelte', source));
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });

  it('extracts a Liquid schema block', () => {
    const source = '{% schema %}\n{"name": "Hero"}\n{%- endschema -%}\n';
    const names = extractFromSource('sections/hero.liquid', source).nodes.map((n) => n.name);
    expect(names).toContain('Hero');
  });

  it('extracts a Liquid file of repeated unclosed schema tags in linear time', () => {
    const { ms } = timed(() => extractFromSource('sections/bad.liquid', '{%schema%}a'.repeat(200_000)));
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('drupal docblock hooks', () => {
  it('pairs a hook docblock with the function after blank lines', () => {
    const src = '<?php\n/**\n * Implements hook_menu().\n */\n\n\nfunction mod_menu() {}\n';
    const { references } = drupalResolver.extract!('mod/mod.module', src);
    expect(references.map((r) => r.referenceName)).toContain('hook_menu');
  });

  it('does not reach from one docblock into a later comment', () => {
    const src = '<?php\n/**\n * Implements hook_menu().\n */\n$x = 1;\n/** other */\nfunction other_fn() {}\n';
    const { references } = drupalResolver.extract!('other/other.module', src);
    expect(references.map((r) => r.referenceName)).not.toContain('hook_menu');
  });

  it('is linear on a long run of blank lines after a hook docblock', () => {
    const src = `/**@Implements\thook_0()*/\n${'\n'.repeat(100_000)}x`;
    const { ms } = timed(() => drupalResolver.extract!('m/m.module', src));
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('vapor routes', () => {
  it('keeps path segments with white space around the arguments', () => {
    const { nodes } = vaporResolver.extract!('routes.swift', 'app.get( "users" ,  ":id",\n use: show)\n');
    expect(nodes[0]?.name).toBe('GET /users/:id');
  });

  it('is linear on arguments that never reach `use:`', () => {
    const { ms } = timed(() => vaporResolver.extract!('routes.swift', `a.get(x,${'\t\t,'.repeat(100_000)}!`));
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('withoutTypeArguments', () => {
  it('drops nested type arguments', () => {
    expect(withoutTypeArguments('java.util.Map<String, List<Item>>')).toBe('java.util.Map');
    expect(withoutTypeArguments('List<String>[]')).toBe('List[]');
  });

  it('is linear on repeated unclosed `<`', () => {
    const { ms } = timed(() => withoutTypeArguments('<'.repeat(400_000)));
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('extractSearchTerms compounds', () => {
  it('keeps camelCase and PascalCase words whole', () => {
    const terms = extractSearchTerms('scrapeLoop UserService getHTTPResponse XmlHTTP plain snake_case');
    expect(terms).toEqual(
      expect.arrayContaining(['scrapeloop', 'userservice', 'gethttpresponse', 'xmlhttp']),
    );
    expect(terms).not.toContain('snakecase');
  });

  it('is linear on a long run of humps', () => {
    const { ms } = timed(() => extractSearchTerms(`${'Aa'.repeat(50_000)}_`));
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });
});

describe('trimTrailing', () => {
  it('drops only the run that ends the text', () => {
    expect(trimTrailing('a\n\n', '\n')).toBe('a');
    expect(trimTrailing('play:with:', ':')).toBe('play:with');
    expect(trimTrailing('a:b', ':')).toBe('a:b');
  });

  it('is linear on a long run that does not end the text', () => {
    const text = `${'\n'.repeat(400_000)}x`;
    const { value, ms } = timed(() => trimTrailing(text, '\n'));
    expect(value).toBe(text);
    expect(ms).toBeLessThan(LINEAR_BUDGET_MS);
  });
});
