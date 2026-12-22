/**
 * Numbers claimed must have been read.
 *
 * A report-shaped answer that states figures from local documents should
 * state figures the tools actually returned this submit — not recalled,
 * rounded-by-memory or invented ones. This module compares the "claim
 * numbers" of an answer (amounts, percentages, ≥4-digit values; years, dates
 * and small counts are ignored) with every number in this submit's tool
 * results, the user's own messages and the arguments the model passed to its tools (never what it wrote into a file), across EN/DE spellings (13800 =
 * 13.800 = 13,800.00 €, 19 % = 0.19); a figure shown coarser than a backed
 * value, rounded at its own precision, also in a larger unit ("418 €" for 417,67; "82,2 Mio." for 82.211.508), and a figure one
 * step from backed figures count as backed (`numeric-derivation.ts`). Pure and language-neutral; the
 * final-turn gate that uses it fails open (one steer, never a block).
 */

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { asciiDigits } from "../../utils/text-utils.js";
import { FILE_WRITE_TOOLS, resolveObservedWritePaths } from "../../tools/tool-effects.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import {
  buildEvidencePassages,
  ClaimTarget,
  coveredByPairs,
  coveredByPassage,
  coveredByWrittenProduct,
  textOperands,
  type EvidencePassages,
  type Operand
} from "./numeric-derivation.js";
import {
  canonical,
  DATE_LIKE_RE,
  listParts,
  NUMBER_RE,
  numeralMultiplierAt,
  parseCandidates,
  shownDecimals,
  UNIT_SUFFIX_RE,
  withoutDates,
  writtenValues
} from "./numeric-tokens.js";
import { trimTrailing } from "../../utils/char-trim.js";

export type { EvidencePassages } from "./numeric-derivation.js";

/** Tools whose results are local-document evidence. */
export const DOCUMENT_EVIDENCE_TOOLS = new Set([
  "workspace_read",
  "workspace_search",
  "search_project_knowledge",
  "workspace_navigate",
  "run_analysis"
]);

export interface ClaimNumber {
  raw: string;
  values: number[];
}

/** Figures an answer asserts (amounts, percents, values ≥ 1000 that are not years; dates are blanked). */
export function extractClaimNumbers(text: string): ClaimNumber[] {
  const claims: ClaimNumber[] = [];
  const seen = new Set<string>();
  const plain = withoutDates(text);
  for (const match of plain.matchAll(NUMBER_RE)) {
    const number = match[1]!;
    const unit = (match[2] ?? "").trim();
    const multiplier = numeralMultiplierAt(plain, (match.index ?? 0) + match[0].length);
    // Both readings: evidence may write the figure scaled (150000000) or as
    // the same numeral ("1.5億" in a source document).
    const written = parseCandidates(number);
    const values =
      multiplier === 1 ? written : [...written, ...written.map((value) => value * multiplier)];
    if (values.length === 0) continue;
    const magnitude = Math.max(...values.map(Math.abs));
    const year = /^(?:19|20)\d{2}$/.test(number) && !unit;
    const significant = Boolean(unit) || magnitude >= 1000 || /[.,]\d+$/.test(number);
    if (year || !significant) continue;
    const key = `${number}${unit}`;
    if (seen.has(key)) continue;
    seen.add(key);
    claims.push({
      raw: `${number}${unit ? (unit === "%" ? " %" : ` ${unit}`) : ""}`,
      values: unit === "%" ? [...values, ...values.map((v) => v / 100)] : values
    });
  }
  return claims;
}

/**
 * Canonical readings of one numeric cell or token (`13.800` → 13800 and 13.8,
 * `539330.0` → 539330), comparable with `evidenceValues`.
 */
export function numberCandidates(raw: string | number): string[] {
  if (typeof raw === "number") return Number.isFinite(raw) ? [canonical(raw)] : [];
  return parseCandidates(raw.trim()).map(canonical);
}

/** SI-style abbreviations written right after a figure: "5k", "1.2M". */
const SI_SCALE: Readonly<Record<string, number>> = { k: 1e3, K: 1e3, M: 1e6 };

/** Every numeric value mentioned in the evidence texts (canonical strings, sign-free twins included). */
export function evidenceValues(texts: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const text of texts) {
    const normalized = asciiDigits(text).replace(DATE_LIKE_RE, " ");
    for (const match of normalized.matchAll(/[-+]?\d[\d.,\u202f\u00a0'’]*/g)) {
      const raw = trimTrailing(match[0], ".,'’");
      // "5k" / "1.2M" in a brief: the thousands or millions it abbreviates.
      const scale = SI_SCALE[normalized.charAt((match.index ?? 0) + match[0].length)] ?? 1;
      // "Januar,12000,8000" (a CSV line) is three cells, not one figure.
      for (const part of [raw, ...listParts(raw)]) {
        for (const value of parseCandidates(part)) {
          out.add(canonical(value));
          if (scale !== 1) out.add(canonical(value * scale));
          // A credit of -150,00 backs "Gutschrift 150 €".
          out.add(canonical(Math.abs(value)));
          // A percentage cell stored as 0.19 backs a claim of 19 %.
          out.add(canonical(value * 100));
        }
      }
    }
  }
  return out;
}

const percentClaim = (claim: ClaimNumber) => claim.raw.endsWith("%");
const MAX_ANSWER_ANCHORS = 24; // @provenance cap
const DERIVATION_PASSES = 2;

/**
 * Claim numbers of `answer` that no evidence value backs — directly, or one
 * arithmetic step from backed figures (`numeric-derivation.ts`): two figures
 * of one tool-result passage, two backed figures the answer states (or their
 * total), figures on the claim's own line, a product the line writes out.
 * A figure derived this way is an operand for the next ("215 € × 12 =
 * 2.580 €, + 150 € = 2.730 €").
 */
export function unverifiedClaims(
  answer: string,
  evidence: ReadonlySet<string>,
  passages?: EvidencePassages
): string[] {
  return unbackedClaims(extractClaimNumbers(answer), answer, evidence, passages);
}

/**
 * `unverifiedClaims` for claims the caller extracted itself (a deliverable
 * reads figures by where they stand, not only by their spelling); `answer` is
 * the text the claims were read from; `multiplicative` also accepts a product
 * or quotient of two backed figures.
 */
export function unbackedClaims(
  claims: readonly ClaimNumber[],
  answer: string,
  evidence: ReadonlySet<string>,
  passages?: EvidencePassages,
  multiplicative = false
): string[] {
  const evidenceNumbers = [...evidence].map(Number).filter(Number.isFinite);
  let open = claims.filter(
    (claim) =>
      !claim.values.some((value) => evidence.has(canonical(value))) &&
      !backedByRounding(claim, evidenceNumbers)
  );
  if (open.length === 0) return [];
  // Operands are figures as written ("2.300 €" is 2300, never its 2.3 twin).
  const writtenBacked = (claim: ClaimNumber) =>
    writtenValues(claim.raw.replace(UNIT_SUFFIX_RE, "")).filter((value) =>
      evidence.has(canonical(value))
    );
  const amounts = claims.filter((claim) => !percentClaim(claim));
  const anchors: Operand[] = [...new Set(amounts.flatMap(writtenBacked))]
    .slice(0, MAX_ANSWER_ANCHORS)
    .map((value) => ({ value, percent: false }));
  const statedTotal = amounts.reduce((sum, claim) => sum + (writtenBacked(claim)[0] ?? 0), 0);
  const lines = answer.split("\n");
  const derived: Operand[] = [];
  for (let pass = 0; pass < DERIVATION_PASSES && open.length > 0; pass++) {
    const covered = open.filter((claim) => {
      const target = new ClaimTarget(claim.raw);
      if (
        target.matches(statedTotal, false) ||
        coveredByPairs(target, [...anchors, ...derived], multiplicative)
      )
        return true;
      if (pass === 0 && passages && coveredByPassage(target, passages, multiplicative)) return true;
      const line =
        lines.find((text) => extractClaimNumbers(text).some((own) => own.raw === claim.raw)) ?? "";
      return (
        coveredByWrittenProduct(target, line) ||
        coveredByPairs(target, [...backedLineOperands(line, evidence), ...derived], multiplicative)
      );
    });
    if (covered.length === 0) break;
    for (const claim of covered) {
      for (const value of writtenValues(claim.raw.replace(UNIT_SUFFIX_RE, "")))
        derived.push({ value: Math.abs(value), percent: percentClaim(claim) });
    }
    open = open.filter((claim) => !covered.includes(claim));
  }
  return open.map((claim) => claim.raw);
}

/**
 * A figure shown with fewer decimals than a backed value, rounded half up at
 * its own precision: "418 €" for 417,67, "1.517 €" for 1.516,78. The same value
 * may be written in a larger unit — a power of 1000 apart, its digits unchanged:
 * "82,2 Mio." for 82.211.508, "5.4 MB" for 5.417.198 bytes. Only decimals are
 * dropped otherwise — "1,5 Mio." for 1.487.000 or "417,60" for 417,67 stay open.
 */
function backedByRounding(claim: ClaimNumber, evidenceNumbers: readonly number[]): boolean {
  const decimals = shownDecimals(claim.raw);
  const shown = writtenValues(claim.raw.replace(UNIT_SUFFIX_RE, "")).map(Math.abs);
  if (shown.length === 0) return false;
  return evidenceNumbers.some((value) => {
    const exact = Math.abs(value);
    const rounded = Number(exact.toFixed(decimals));
    if (rounded !== exact && shown.includes(rounded)) return true;
    for (let scale = 1e3; !percentClaim(claim) && scale <= exact && scale <= 1e12; scale *= 1e3) {
      const scaled = Number((exact / scale).toFixed(decimals));
      // A short whole number ("12 €") meets some value's thousands by chance.
      const distinctive = decimals > 0 || scaled >= 100;
      if (distinctive && shown.includes(scaled)) return true;
    }
    return false;
  });
}

/** Backed figures a line writes, any size (each written reading the evidence backs). */
function backedLineOperands(line: string, evidence: ReadonlySet<string>): Operand[] {
  return textOperands(line).filter((operand) => evidence.has(canonical(operand.value)));
}

/** One file however a call names it: `./a.html`, `artifacts/a.html` and `a.html` under it. */
function sameFile(a: string, b: string): boolean {
  const left = a.replace(/^\.\//, "");
  const right = b.replace(/^\.\//, "");
  return left === right || left.endsWith(`/${right}`) || right.endsWith(`/${left}`);
}

/**
 * A read whose every target is a file this request wrote reads the model's own
 * output: the figures in it are the deliverable's, not the user's documents.
 * A read without a named target (a folder-wide search) reads the user's files.
 */
function readsOnlyOwnOutput(argumentsJson: string, written: readonly string[]): boolean {
  if (written.length === 0) return false;
  let args: unknown;
  try {
    args = JSON.parse(argumentsJson);
  } catch (error) {
    noteSuppressedError("numeric-claims.readsOnlyOwnOutput", error, "probe");
    return false;
  }
  const record = isRecord(args) ? args : {};
  const paths: unknown[] = Array.isArray(record.paths) ? (record.paths as unknown[]) : [];
  const targets = [record.path, ...paths].filter(
    (target): target is string => typeof target === "string" && target.trim() !== ""
  );
  return (
    targets.length > 0 && targets.every((target) => written.some((file) => sameFile(target, file)))
  );
}

export interface SubmitDocumentEvidence {
  /** Document tools ran this submit. */
  documentToolsRan: boolean;
  /** Numeric values seen in ANY tool result of the conversation or written by the user (their own figures). */
  values: Set<string>;
  /** Tool-result figures by line, for one-step derivations (`numeric-derivation.ts`). */
  passages?: EvidencePassages;
  /** The conversation carries an image: figures read from it cannot be checked here. */
  imageAttached?: boolean;
}

/** Text parts of a message — never image data. */
function textOf(message: ProviderMessage): string {
  if (typeof message.content === "string") return message.content;
  if (!Array.isArray(message.content)) return "";
  return message.content
    .map((part) =>
      part && typeof part === "object" && "text" in part && typeof part.text === "string"
        ? part.text
        : ""
    )
    .join("\n");
}

/**
 * Evidence of the conversation: every tool result still in history (an earlier
 * turn's read stays citable in a follow-up comparison) plus what the user wrote
 * (figures the user gives are the user's material — a dashboard built from deals
 * listed in the prompt is not invented). Whether documents were read and written
 * paths stay per submit (after the last user message).
 */
export function collectSubmitDocumentEvidence(
  history: readonly ProviderMessage[]
): SubmitDocumentEvidence {
  let start = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i]!.role === "user") {
      start = i + 1;
      break;
    }
  }
  const toolNames = new Map<string, string>();
  const texts: string[] = [];
  const argumentTexts: string[] = [];
  const userTexts = history.filter((message) => message.role === "user").map(textOf);
  let documentToolsRan = false;
  const callArguments = new Map<string, string>();
  const written: string[] = [];
  for (let index = 0; index < history.length; index++) {
    const message = history[index]!;
    const inSubmit = index >= start;
    if (message.role === "assistant") {
      for (const call of message.tool_calls ?? []) {
        toolNames.set(call.id, call.function.name);
        callArguments.set(call.id, call.function.arguments);
        // Figures the model itself passed to a tool (a constant in a script it ran)
        // are its input; what it wrote INTO a file is the deliverable under check.
        if (!FILE_WRITE_TOOLS.has(call.function.name)) argumentTexts.push(call.function.arguments);
      }
      continue;
    }
    if (message.role !== "tool") continue;
    if (typeof message.content === "string") texts.push(message.content);
    if (!inSubmit) continue;
    const name = message.tool_call_id ? toolNames.get(message.tool_call_id) : undefined;
    const argumentsJson = (message.tool_call_id && callArguments.get(message.tool_call_id)) || "";
    if (name && FILE_WRITE_TOOLS.has(name)) {
      const content = typeof message.content === "string" ? message.content : "";
      written.push(
        ...resolveObservedWritePaths({ toolName: name, argumentsJson, resultContent: content })
      );
    }
    if (name && DOCUMENT_EVIDENCE_TOOLS.has(name) && !readsOnlyOwnOutput(argumentsJson, written)) {
      documentToolsRan = true;
    }
  }
  return {
    documentToolsRan,
    values: evidenceValues([...userTexts, ...texts, ...argumentTexts]),
    passages: buildEvidencePassages(texts),
    imageAttached: history.some(
      (message) =>
        message.role === "user" &&
        Array.isArray(message.content) &&
        message.content.some((part) => part.type === "image_url")
    )
  };
}
