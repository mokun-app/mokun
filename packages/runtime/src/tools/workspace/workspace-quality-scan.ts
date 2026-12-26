import { asScalarString } from "../../utils/unknown-record.js";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { lineHoldsCredential } from "../credential-shape.js";
import { selectPrioritizedFindings } from "../finding-priority.js";
import {
  MAX_SCANNED_FILE_BYTES,
  resolveCandidateScanPaths
} from "../../workspace/workspace-scan-utils.js";
import { lexSource, maskSource } from "../../utils/source-lexer.js";
import { notJudgedField } from "../../workspace/third-party-source.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { scanDuplicateChunks, scanRepeatedLiterals } from "./workspace-quality-duplication.js";
import {
  CODE_FILE_RE,
  isScannablePath,
  type LexedFile,
  type QualityFinding
} from "./workspace-quality-finding.js";
import { scanGodFile, type QualitySessionDelta } from "./workspace-quality-god-file.js";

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

/** A file's text, the finding that says why it was not read, or null for nothing to report. */
async function readScanCandidate(
  workspaceRoot: string,
  rel: string
): Promise<{ content: string } | { finding: QualityFinding } | null> {
  try {
    const abs = path.resolve(workspaceRoot, rel);
    const s = await stat(abs);
    if (!s.isFile()) return null;
    if (s.size > MAX_SCANNED_FILE_BYTES) {
      return {
        finding: {
          severity: "info",
          file: rel,
          rule: "file-too-large-to-scan",
          message: `File is ${Math.round(s.size / 1024)} KB, over the ${MAX_SCANNED_FILE_BYTES / 1024} KB scan limit; its content was not checked.`
        }
      };
    }
    return { content: await readFile(abs, "utf8") };
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err
        ? asScalarString((err as { code?: unknown }).code)
        : "";
    // Deleted paths in a change set are not quality failures.
    if (code === "ENOENT") return null;
    return {
      finding: {
        severity: "warning",
        file: rel,
        rule: "unreadable-file",
        message: "File exists but could not be read."
      }
    };
  }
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
    const read = await readScanCandidate(workspaceRoot, rel);
    if (read === null) continue;
    if ("finding" in read) {
      findings.push(read.finding);
      continue;
    }
    const { content } = read;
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
