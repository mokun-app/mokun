import type ts from "typescript";

export interface Site {
  line: number;
  key: string;
}

export const NOT_NOTICE_SOURCES: string[];
export function timerLiterals(sf: ts.SourceFile): Site[];
export function localLimitConstants(sf: ts.SourceFile): Site[];
export function rawToolArgumentParses(sf: ts.SourceFile): Site[];
export function noticeMarkers(sf: ts.SourceFile): Site[];
export function humanTextCuts(sf: ts.SourceFile): Site[];
export function isHumanTextLayer(file: string): boolean;
export function testEnvironmentBranches(sf: ts.SourceFile): Site[];
export function mokunEnvReads(sf: ts.SourceFile): Site[];
export function isBarrel(file: string): boolean;
export function importedNames(
  sf: ts.SourceFile,
  resolve: (specifier: string) => string | undefined
): Array<{ specifier: string; target: string | undefined; names: string[]; all: boolean }>;
export function findUnusedExports(
  files: Array<{ file: string; sf: ts.SourceFile }>,
  candidates: string[],
  resolveFor: (file: string) => (specifier: string) => string | undefined
): {
  unused: Array<{ file: string; name: string; line: number }>;
  testOnly: Array<{ file: string; name: string; line: number }>;
};
