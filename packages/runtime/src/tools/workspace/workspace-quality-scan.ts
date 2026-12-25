import { asScalarString } from "../../utils/unknown-record.js";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { lineHoldsCredential } from "../credential-shape.js";
import { selectPrioritizedFindings } from "../finding-priority.js";
import {
  BROAD_CODE_FILE_RE,
  isTestFilePath,
  MAX_SCANNED_FILE_BYTES,
  resolveCandidateScanPaths
} from "../../workspace/workspace-scan-utils.js";
import { lexSource, maskSource, type LexToken } from "../../utils/source-lexer.js";
import { notJudgedField } from "../../workspace/third-party-source.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const CODE_FILE_RE = BROAD_CODE_FILE_RE;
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

/**
 * Smell at 400+; session-delta error at 650+ — always model-visible as an explicit line budget.
 * @provenance contract
 */
export const GOD_FILE_SMELL_LINES = 400;
// @provenance contract
export const GOD_FILE_ERROR_LINES = 650;

/**
 * Session evidence for quality severity.
 * God-file size is a suggestion everywhere except an explicitly requested
 * quality/refactor pass (`qualityPassRequested`). Safety rules (eval, secrets)
 * are not gated here — they stay errors regardless of session delta.
 */
export interface QualitySessionDelta {
  createdPaths?: readonly string[];
  modifiedPaths?: readonly string[];
  baselineLineCountByPath?: Readonly<Record<string, number>>;
  qualityPassRequested?: boolean;
}

export function normalizeQualityRelPath(rel: string): string {
  return rel.replace(/\\/g, "/").replace(/^\.\//, "");
}

function toBaselineRecord(
  raw: ReadonlyMap<string, number> | Readonly<Record<string, number>> | undefined
): Record<string, number> {
  if (!raw) return {};
  const entries: Array<[string, number]> = Symbol.iterator in raw ? [...raw] : Object.entries(raw);
  return Object.fromEntries(entries.map(([k, v]) => [normalizeQualityRelPath(k), v]));
}

export function buildQualitySessionDelta(input: {
  createdPaths?: Iterable<string>;
  modifiedPaths?: Iterable<string>;
  baselineLineCountByPath?: ReadonlyMap<string, number> | Readonly<Record<string, number>>;
  qualityPassRequested?: boolean;
}): QualitySessionDelta {
  return {
    createdPaths: [...(input.createdPaths ?? [])].map(normalizeQualityRelPath),
    modifiedPaths: [...(input.modifiedPaths ?? [])].map(normalizeQualityRelPath),
    baselineLineCountByPath: toBaselineRecord(input.baselineLineCountByPath),
    ...(input.qualityPassRequested ? { qualityPassRequested: true } : {})
  };
}

/**
 * True when a 650+ JS/TS god-file fails the error channel (Done-deny).
 *
 * Brownfield fail-open: line-count is a
 * maintainability smell, not a correctness gate. A real, already-running
 * project routinely carries 650+ files; touching one must not turn a working
 * tree into a wall, and a plan-shaped build must not guess at the threshold
 * through four verify rounds. The finding always renders as a model-visible
 * suggestion with the exact budget — the only error left is an explicit
 * quality-pass ask, where the user asked for this exact fight.
 */
export function godFileErrorArmed(input: {
  rel: string;
  lineCount: number;
  delta?: QualitySessionDelta;
}): boolean {
  if (input.lineCount < GOD_FILE_ERROR_LINES) return false;
  return input.delta?.qualityPassRequested === true;
}

export function resolveGodFileSeverity(input: {
  lineCount: number;
  isTest: boolean;
  isJsTsFamily: boolean;
  rel: string;
  delta?: QualitySessionDelta;
}): QualitySeverity {
  if (
    input.lineCount >= GOD_FILE_ERROR_LINES &&
    !input.isTest &&
    input.isJsTsFamily &&
    godFileErrorArmed({
      rel: input.rel,
      lineCount: input.lineCount,
      ...(input.delta ? { delta: input.delta } : {})
    })
  ) {
    return "error";
  }
  // Suggestion severity: the finding always names the budget (see scanGodFile)
  // so a build can shed lines to the limit without a Done wall — brownfield or
  // not.
  return "warning";
}

export function countLines(content: string): number {
  if (!content) return 0;
  return content.split(/\r?\n/).length;
}

function isScannablePath(rel: string): boolean {
  if (BUILD_OUTPUT_RE.test(rel)) return false;
  return CODE_FILE_RE.test(rel);
}

function scanGodFile(rel: string, content: string, delta?: QualitySessionDelta): QualityFinding[] {
  const lines = countLines(content);
  const isTest = isTestFilePath(rel);
  if (lines < GOD_FILE_SMELL_LINES) return [];

  // Hard "error" at 650+ is a TS/JS maintainability gate — only when the user
  // asked for a quality pass. Every other case (created this session, grown
  // across the threshold, or long-standing brownfield) is a suggestion with the
  // exact budget spelled out: the model must never have to reverse-engineer the
  // limit from repeated failing verifications.
  const isJsTsFamily = /\.(?:[cm]?[jt]sx?|svelte|vue)$/i.test(rel);
  const severity = resolveGodFileSeverity({
    lineCount: lines,
    isTest,
    isJsTsFamily,
    rel,
    ...(delta ? { delta } : {})
  });
  const shed = lines - GOD_FILE_ERROR_LINES;
  const overLimit = shed > 0 ? ` ${shed} over the ${GOD_FILE_ERROR_LINES}-line error budget.` : "";
  return [
    {
      severity,
      file: rel,
      rule: "god-file",
      message:
        `File has ${lines} lines — likely too large for a single module.${overLimit} ` +
        `Limit: ${GOD_FILE_SMELL_LINES} (smell) / ${GOD_FILE_ERROR_LINES} (error budget; ${severity === "error" ? "active" : "advisory"}).`,
      hint:
        severity === "error"
          ? `A quality pass was requested. Split into focused modules (components, services, hooks, types, config); shed at least ${shed} lines. Re-export from a thin barrel if needed.`
          : `Suggestion, not a Done blocker. Split into focused modules (components, services, hooks, types, config) and shed ${Math.max(0, shed)} lines to reach ${GOD_FILE_ERROR_LINES}. A thin re-export barrel is fine.`
    }
  ];
}

function looksLikeCodeChunk(rel: string, joined: string): boolean {
  if (/\.py$/i.test(rel)) {
    return /\b(?:def |class |async def |return |import |from |if |for |while )/.test(joined);
  }
  if (/\.rs$/i.test(rel)) {
    return /\b(?:fn |struct |impl |enum |let |return |mod |use )/.test(joined);
  }
  if (/\.go$/i.test(rel)) {
    return /\b(?:func |type |struct |return |package |import )/.test(joined);
  }
  return /(function|class|const |let |return |async |=>)/.test(joined);
}

function extractChunkFingerprints(rel: string, file: LexedFile): string[] {
  const lines = maskSource(file.content, file.tokens, { comments: true })
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim());
  const fingerprints: string[] = [];
  const windowSize = 5;

  for (let i = 0; i <= lines.length - windowSize; i++) {
    const window = lines.slice(i, i + windowSize);
    if (window.some((line) => line.length < 12)) continue;
    if (window.every((line) => /^(?:import |export |from |use |package |#|\/\/)/.test(line))) {
      continue;
    }
    const joined = window.join("\n");
    if (joined.length < 80) continue;
    if (!looksLikeCodeChunk(rel, joined)) continue;
    fingerprints.push(joined);
  }
  return fingerprints;
}

/** A scanned file with its comment / string / regex regions located once. */
interface LexedFile {
  content: string;
  tokens: LexToken[];
}

function scanDuplicateChunks(filesByPath: Map<string, LexedFile>): QualityFinding[] {
  const byFingerprint = new Map<string, Set<string>>();

  for (const [rel, file] of filesByPath) {
    if (!isScannablePath(rel) || isTestFilePath(rel)) continue;
    for (const fp of extractChunkFingerprints(rel, file)) {
      const files = byFingerprint.get(fp) ?? new Set<string>();
      files.add(rel);
      byFingerprint.set(fp, files);
    }
  }

  const findings: QualityFinding[] = [];
  for (const [fp, files] of byFingerprint) {
    if (files.size < 2) continue;
    const list = [...files].sort();
    findings.push({
      severity: "warning",
      file: list[0]!,
      rule: "duplicate-logic-block",
      message: `Similar ${fp.split("\n").length}-line logic block also appears in: ${list.slice(1).join(", ")}`,
      hint: "Extract shared logic into one module (util/service/hook) and import it instead of copying."
    });
    if (findings.length >= 8) break;
  }
  return findings;
}

const MODULE_SPECIFIER_CONTEXT_RE = /(?:\bfrom|\bimport|\brequire\s*\(|\bimport\s*\()\s*$/;

function extractStringLiterals(file: LexedFile): string[] {
  const { content, tokens } = file;
  const literals: string[] = [];
  const code = maskSource(content, tokens, { comments: true, strings: true });
  for (const token of tokens) {
    if (token.kind !== "string" || token.partial) continue;
    const raw = content.slice(token.bodyStart, token.bodyEnd);
    const value = raw.trim();
    if (value.length < 16 || raw.includes("\\")) continue;
    if (/^https?:\/\//.test(value)) continue;
    if (/^[a-z_]+$/i.test(value) && value.length < 24) continue;
    if (MODULE_SPECIFIER_CONTEXT_RE.test(code.slice(Math.max(0, token.start - 24), token.start))) {
      continue;
    }
    literals.push(value);
  }
  return literals;
}

function scanRepeatedLiterals(filesByPath: Map<string, LexedFile>): QualityFinding[] {
  const literalFiles = new Map<string, Set<string>>();

  for (const [rel, file] of filesByPath) {
    if (!isScannablePath(rel) || isTestFilePath(rel)) continue;
    for (const literal of extractStringLiterals(file)) {
      const files = literalFiles.get(literal) ?? new Set<string>();
      files.add(rel);
      literalFiles.set(literal, files);
    }
  }

  const findings: QualityFinding[] = [];
  for (const [literal, files] of literalFiles) {
    if (files.size < 3) continue;
    const preview = literal.length > 48 ? `${literal.slice(0, 45)}…` : literal;
    findings.push({
      severity: "warning",
      rule: "repeated-literal",
      file: [...files][0]!,
      message: `String literal "${preview}" appears in ${files.size} files — consider a shared constant/config.`,
      hint: "Move to config/env/constants module and import once."
    });
    if (findings.length >= 6) break;
  }
  return findings;
}

function scanSecuritySmells(rel: string, file: LexedFile): QualityFinding[] {
  const findings: QualityFinding[] = [];
  // Calls and assignments are looked up in code only; a secret is a string, so
  // its view keeps string bodies and drops comments.
  const codeLines = maskSource(file.content, file.tokens, { comments: true, strings: true }).split(
    /\r?\n/
  );
  const valueLines = maskSource(file.content, file.tokens, { comments: true }).split(/\r?\n/);

  for (let i = 0; i < codeLines.length; i++) {
    const line = codeLines[i]!;
    const valueLine = valueLines[i]!;

    if (/\beval\s*\(/.test(line)) {
      findings.push({
        severity: "error",
        file: rel,
        line: i + 1,
        rule: "no-eval",
        message: "eval() is unsafe and hard to maintain.",
        hint: "Parse JSON/data explicitly or use a safe interpreter pattern."
      });
    }

    if (/\bnew\s+Function\s*\(/.test(line)) {
      findings.push({
        severity: "error",
        file: rel,
        line: i + 1,
        rule: "no-new-function",
        message: "new Function() is equivalent to eval — avoid dynamic code execution.",
        hint: "Use static functions, parsers, or vetted sandboxing."
      });
    }

    if (/\.innerHTML\s*=/.test(line) || /dangerouslySetInnerHTML/.test(line)) {
      findings.push({
        severity: "warning",
        file: rel,
        line: i + 1,
        rule: "unsafe-html-injection",
        message: "Direct HTML injection — XSS risk if content is not fully trusted/sanitized.",
        hint: "Prefer textContent, framework-safe rendering, or a vetted sanitizer."
      });
    }

    if (
      lineHoldsCredential(valueLine) &&
      !/(process\.env|import\.meta\.env|getenv|os\.environ)/.test(valueLine)
    ) {
      findings.push({
        severity: "error",
        file: rel,
        line: i + 1,
        rule: "hardcoded-secret",
        message: "Possible hardcoded secret/credential in source.",
        hint: "Use environment variables or a secrets manager; never commit real credentials."
      });
    }
  }
  return findings;
}

const STALE_DEP_PATTERNS: Array<{ re: RegExp; message: string }> = [
  {
    re: /"react"\s*:\s*"\^?16\./,
    message: "React 16 is EOL — prefer React 18+ unless repo is locked."
  },
  {
    re: /"react"\s*:\s*"\^?17\./,
    message: "React 17 is dated — prefer React 18+ for new work in this repo."
  },
  {
    re: /"vue"\s*:\s*"\^?2\./,
    message: "Vue 2 reached EOL — use Vue 3 for new code unless migrating is out of scope."
  },
  { re: /"express"\s*:\s*"\^?3\./, message: "Express 3 is ancient — use Express 4+." },
  {
    re: /"node"\s*:\s*"\^?(?:0\.|4\.|6\.|8\.|10\.|12\.|14\.)/,
    message: "Node engines field targets an unsupported/old runtime."
  }
];

async function scanDependencyFreshness(workspaceRoot: string): Promise<QualityFinding[]> {
  const pkgPath = path.join(workspaceRoot, "package.json");
  let raw: string;
  try {
    raw = await readFile(pkgPath, "utf8");
  } catch (error) {
    noteSuppressedError("workspace-quality-scan.scanDependencyFreshness", error, "probe");
    return [];
  }

  const findings: QualityFinding[] = [];
  for (const { re, message } of STALE_DEP_PATTERNS) {
    if (re.test(raw)) {
      findings.push({
        severity: "info",
        file: "package.json",
        rule: "stale-dependency-hint",
        message,
        hint: "Align new dependencies with the repo's stack; use web_search for current LTS/stable versions before adding packages."
      });
    }
  }
  return findings;
}

export interface WorkspaceQualityScanOptions {
  workspaceRoot: string;
  paths?: string[];
  maxFiles?: number;
  /** When omitted, god-file errors fail open (warning) unless qualityPassRequested. */
  sessionDelta?: QualitySessionDelta;
}

export async function workspaceQualityScan(options: WorkspaceQualityScanOptions): Promise<string> {
  const { workspaceRoot } = options;
  const maxFiles =
    typeof options.maxFiles === "number"
      ? Math.max(1, Math.min(120, Math.floor(options.maxFiles)))
      : 60;

  const requested = Array.isArray(options.paths)
    ? options.paths.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0
      )
    : undefined;

  const { paths, thirdParty } = await resolveCandidateScanPaths({
    workspaceRoot,
    ...(requested && requested.length > 0 ? { requestedPaths: requested } : {}),
    filePattern: CODE_FILE_RE,
    maxFiles,
    fallbackLimit: Math.min(maxFiles, 40)
  });
  const uniquePaths = paths.filter((p) => isScannablePath(p));
  const notJudged = notJudgedField(thirdParty);

  const findings: QualityFinding[] = [];
  const filesByPath = new Map<string, LexedFile>();

  for (const rel of uniquePaths) {
    let content: string;
    try {
      const abs = path.resolve(workspaceRoot, rel);
      const s = await stat(abs);
      if (!s.isFile()) continue;
      if (s.size > MAX_SCANNED_FILE_BYTES) {
        findings.push({
          severity: "info",
          file: rel,
          rule: "file-too-large-to-scan",
          message: `File is ${Math.round(s.size / 1024)} KB, over the ${MAX_SCANNED_FILE_BYTES / 1024} KB scan limit; its content was not checked.`
        });
        continue;
      }
      content = await readFile(abs, "utf8");
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err
          ? asScalarString((err as { code?: unknown }).code)
          : "";
      // Deleted paths in a change set are not quality failures.
      if (code === "ENOENT") continue;
      findings.push({
        severity: "warning",
        file: rel,
        rule: "unreadable-file",
        message: "File exists but could not be read."
      });
      continue;
    }
    const file: LexedFile = { content, tokens: lexSource(content, rel) };
    filesByPath.set(rel, file);
    findings.push(...scanGodFile(rel, content, options.sessionDelta));
    findings.push(...scanSecuritySmells(rel, file));
  }

  findings.push(...scanDuplicateChunks(filesByPath));
  findings.push(...scanRepeatedLiterals(filesByPath));
  findings.push(...(await scanDependencyFreshness(workspaceRoot)));

  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warning").length;
  const success = errors === 0;

  if (uniquePaths.length === 0) {
    return JSON.stringify({
      success: true,
      scanned_files: 0,
      summary: "No scannable code files in the requested paths.",
      ...notJudged,
      findings: []
    });
  }

  return JSON.stringify({
    success,
    scanned_files: uniquePaths.length,
    error_count: errors,
    warning_count: warnings,
    ...notJudged,
    summary: success
      ? warnings > 0
        ? `Quality scan passed with ${warnings} warning(s). Review before shipping.`
        : "Quality scan passed."
      : `Quality scan failed: ${errors} error(s), ${warnings} warning(s). Fix errors before declaring done.`,
    // Errors first so cap/truncation cannot bury the findings that fail done-gates.
    findings: selectPrioritizedFindings(findings, 40)
  });
}
