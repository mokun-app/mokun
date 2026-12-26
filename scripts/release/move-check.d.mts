export const REPO_ROOT: string;

export interface MoveCheckResult {
  renames: Array<{ from: string; to: string }>;
  edited: string[];
  removed: string[];
  mentions: Array<{ needle: string; file: string; lines: number[] }>;
  mocks: string[];
}

export function moveInvariantText(
  text: string,
  fileName?: string
): { imports: string[]; body: string };
export function isPureMove(before: string, after: string, fileName?: string): boolean;
export function danglingMockPaths(
  abs: string,
  text?: string
): Array<{ specifier: string; line: number }>;
export function renamedFiles(base: string, cwd?: string): Array<{ from: string; to: string }>;
export function removedFiles(base: string, cwd?: string): string[];
export function mentionsOf(needle: string, text: string, movedTo?: string): number[];
export function packageRelativeStem(repoPath: string): string;
export function checkMoves(base?: string, cwd?: string): MoveCheckResult;
