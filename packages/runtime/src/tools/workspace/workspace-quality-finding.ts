/** What a quality finding is, the scanned file it comes from, and which paths are scanned. */

import { BROAD_CODE_FILE_RE } from "../../workspace/workspace-scan-utils.js";
import type { LexToken } from "../../utils/source-lexer.js";

export const CODE_FILE_RE = BROAD_CODE_FILE_RE;
const BUILD_OUTPUT_RE = /(?:^|\/)(?:dist|build)\//i;

export type QualitySeverity = "error" | "warning" | "info";

export interface QualityFinding {
  severity: QualitySeverity;
  file: string;
  line?: number;
  rule: string;
  message: string;
  hint?: string;
}

/** A scanned file with its comment / string / regex regions located once. */
export interface LexedFile {
  content: string;
  tokens: LexToken[];
}

export function isScannablePath(rel: string): boolean {
  if (BUILD_OUTPUT_RE.test(rel)) return false;
  return CODE_FILE_RE.test(rel);
}
