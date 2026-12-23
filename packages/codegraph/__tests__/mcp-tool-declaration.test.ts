/**
 * The declared tool surface is what a host pins and re-asks the user about, so
 * it must not move with the size of the index.
 */
import { describe, it, expect } from 'vitest';
import type CodeGraph from '../src/index';
import { ToolHandler } from '../src/mcp/tools';

const declaredFor = (fileCount: number) =>
  new ToolHandler({ getStats: () => ({ fileCount }) } as unknown as CodeGraph).getTools();

describe('tool declarations', () => {
  it('stay the same while files are added or removed', () => {
    expect(declaredFor(601)).toEqual(declaredFor(600));
    expect(declaredFor(16000)).toEqual(declaredFor(600));
  });
});
