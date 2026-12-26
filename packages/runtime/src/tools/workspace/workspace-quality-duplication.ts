/** Logic blocks and string literals copied across the scanned files. */

import { isTestFilePath } from "../../workspace/workspace-scan-utils.js";
import { maskSource } from "../../utils/source-lexer.js";
import {
  isScannablePath,
  type LexedFile,
  type QualityFinding
} from "./workspace-quality-finding.js";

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

export function scanDuplicateChunks(filesByPath: Map<string, LexedFile>): QualityFinding[] {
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

export function scanRepeatedLiterals(filesByPath: Map<string, LexedFile>): QualityFinding[] {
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
