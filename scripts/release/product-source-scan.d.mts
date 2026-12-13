import type ts from "typescript";

export const REPO_ROOT: string;
export const FUNCTION_LENGTH_THRESHOLD: number;
export const FUNCTION_LENGTH_BASELINE_PATH: string;
export const NUMERIC_PROVENANCE_BASELINE_PATH: string;
export const PROVENANCE_KINDS: string[];
export const SOURCE_RULES_BASELINE_PATH: string;
export const HISTORY_PATTERNS: Record<string, RegExp>;
export const EXTENDED_HISTORY_PATTERNS: Record<string, { regex: RegExp; conditional?: boolean }>;

export interface ScannedFunction {
  key: string;
  length: number;
}
export interface ScannedComment {
  line: number;
  text: string;
}
export interface HistoryHit {
  file: string;
  line: number;
  pattern: string;
  count: number;
}
export interface NumericConstant {
  key: string;
  line: number;
  kind: string | undefined;
}

export interface WiringMember {
  key: string;
  name: string;
  line: number;
  testSeam: boolean;
}

export interface RuleSite {
  file: string;
  line: number;
  key: string;
}
export interface SourceRulesMeasure {
  extendedHistory: Record<string, number>;
  timerLiterals: Record<string, number>;
  localLimitConstants: Record<string, number>;
  rawToolArgumentParses: Record<string, number>;
  humanTextCuts: Record<string, number>;
  testEnvironmentBranches: Record<string, number>;
  unusedExports: Record<string, number>;
  unlistedMarkers: string[];
}
export interface UnusedExportSite {
  file: string;
  name: string;
  line: number;
}

export const SOURCE_RULE_NAMES: string[];
export function countByFile(sites: Array<{ file: string; count?: number }>): Record<string, number>;
export function measureSourceRules(
  root?: string,
  scan?: ReturnType<typeof scanProductSources>
): SourceRulesMeasure;
export function scanUnusedExports(root?: string): {
  unused: UnusedExportSite[];
  testOnly: UnusedExportSite[];
};
export function scanNoticeMarkers(root?: string): RuleSite[];
export function registeredNoticeHeads(root?: string): Set<string>;
export function unlistedNoticeMarkers(
  markerSites: RuleSite[],
  registered: Set<string>,
  documentedText: string
): string[];
export function listProductTsFiles(root?: string): string[];
export function measureFunctions(sf: ts.SourceFile, minLength?: number): ScannedFunction[];
export function extractComments(sf: ts.SourceFile): ScannedComment[];
export function historyMarkers(
  comments: ScannedComment[],
  options?: { guiRuleRefs?: boolean; extended?: boolean }
): Array<{ line: number; pattern: string; count: number }>;
export function numericConstants(sf: ts.SourceFile): NumericConstant[];
export function optionalWiringMembers(sf: ts.SourceFile): WiringMember[];
export function writtenMemberNames(sf: ts.SourceFile): Set<string>;
export function scanProductSources(root?: string): {
  fileCount: number;
  functions: Record<string, number>;
  historyHits: HistoryHit[];
  extendedHistoryHits: HistoryHit[];
  sites: Record<string, RuleSite[]>;
  numeric: NumericConstant[];
  wiring: Array<WiringMember & { file: string }>;
  writtenNames: Set<string>;
};
