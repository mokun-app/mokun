/**
 * Figures one arithmetic step away from figures that are backed.
 *
 * An answer that compares offers states totals the documents never print
 * ("Rechenwerk 2.300 + 400 = 2.700 €", "3.000 € − 15 % = 2.550 €"). Those are
 * computed, not invented; a gate that calls them unverified costs a turn and
 * a revision the user did not ask for. The operands sit where a reader would
 * look for them:
 *
 *  - two figures of one passage of a tool result (the same or the next line:
 *    "3.000 EUR … 15 % Rabatt", a price and its one-off fee);
 *  - backed figures the answer itself writes — anywhere for two of its
 *    amounts, on the claim's own line (a table row, a sentence) for any
 *    figure including percentages, and figures it already derived;
 *  - a multiplication the line writes out ("215 € × 12"), whose operands are
 *    claims of their own.
 *
 * Steps: sum, difference, ratio and change in percent, applying a percentage
 * (a ± p %, its factor 1 ± p/100, its complement 100 − p). Calibrated on 439
 * dev answers with figures (`mokun-desc-eval`, invented figures
 * planted into real answers): flagged answers 115 → 65, invented figures
 * accepted 12 % → 2 % (the old 12 % came from reading "15.180" as 15.18 too —
 * `writtenValues`). Free pairs of ANY two evidence figures accepted ~20 %.
 * A written deliverable asks for `multiplicative` steps on top (product,
 * quotient, a monthly price's year): its line totals and per-unit prices are
 * computed, not recalled (`deliverable-figures.ts`, calibrated there); a chat
 * answer's gate leaves them off.
 * Pure and language-neutral.
 */

import { numberTokens, shownDecimals, UNIT_SUFFIX_RE, writtenValues } from "./numeric-tokens.js";

export interface Operand {
  value: number;
  percent: boolean;
}

/** A figure a step can use: percentages, decimals and values ≥ 10 — not list markers, rule numbers or years. */
export const usableOperand = (operand: Operand) =>
  operand.percent ||
  !Number.isInteger(operand.value) ||
  (Math.abs(operand.value) >= 10 && !(operand.value >= 1900 && operand.value <= 2099));

/** A monthly price's yearly figure multiplies by it without the brief saying so. */
const MONTHS_PER_YEAR: Operand = { value: 12, percent: false };

/** What a product or quotient may use: a quantity of two to nine ("9 m²") is an operand there, a list marker is not. */
export const usableFactor = (operand: Operand) =>
  usableOperand(operand) || (Number.isInteger(operand.value) && Math.abs(operand.value) >= 2);

/** What a claim shows: the values it can mean, at the precision it shows them. */
export class ClaimTarget {
  readonly percent: boolean;
  private readonly decimals: number;
  private readonly values: number[];

  constructor(raw: string) {
    this.percent = raw.endsWith("%");
    this.decimals = shownDecimals(raw);
    this.values = writtenValues(raw.replace(UNIT_SUFFIX_RE, "")).map((value) => this.round(value));
  }

  private round(value: number): number {
    return Number(Math.abs(value).toFixed(this.decimals));
  }

  matches(value: number, percent: boolean): boolean {
    return (
      percent === this.percent && Number.isFinite(value) && this.values.includes(this.round(value))
    );
  }
}

type Result = readonly [value: number, percent: boolean];

/**
 * Every result of one step on `a` and `b` (in that order). `multiplicative`
 * adds product and quotient: a deliverable states line totals and per-unit
 * prices (area × rate, budget ÷ members) that a chat answer's calibration
 * did not need.
 */
function stepResults(a: Operand, b: Operand, multiplicative: boolean): Result[] {
  if (a.percent && b.percent)
    return [
      [a.value + b.value, true],
      [a.value - b.value, true]
    ];
  if (a.percent) return [];
  if (b.percent) {
    const p = b.value / 100;
    return [a.value * p, a.value * (1 - p), a.value * (1 + p), a.value / (1 + p)].map(
      (value) => [value, false] as const
    );
  }
  const results: Result[] = [
    [a.value + b.value, false],
    [a.value - b.value, false]
  ];
  if (b.value !== 0)
    results.push([(a.value / b.value) * 100, true], [((a.value - b.value) / b.value) * 100, true]);
  if (multiplicative) {
    results.push([a.value * b.value, false]);
    if (b.value !== 0) results.push([a.value / b.value, false]);
  }
  return results;
}

/** A percentage's own forms: factor (0,15), discount / surcharge factor (0,85 / 1,15), complement (85 %). */
function percentForms(percent: Operand): Result[] {
  const p = percent.value / 100;
  return [
    [p, false],
    [1 - p, false],
    [1 + p, false],
    [100 - percent.value, true]
  ];
}

/** The target is one step from two of `operands` (or a form of one of its percentages). */
export function coveredByPairs(
  target: ClaimTarget,
  operands: readonly Operand[],
  multiplicative = false
): boolean {
  const factors = multiplicative && !target.percent;
  const usable = operands.filter(factors ? usableFactor : usableOperand);
  if (factors) usable.push(MONTHS_PER_YEAR);
  for (const a of usable) {
    if (a.percent && percentForms(a).some(([value, percent]) => target.matches(value, percent)))
      return true;
    for (const b of usable) {
      if (
        a !== b &&
        stepResults(a, b, multiplicative).some(([value, percent]) => target.matches(value, percent))
      )
        return true;
    }
  }
  return factors && coveredByYearWithDiscount(target, usable);
}

/** A monthly price's year with a percentage taken off or added ("$8 × 12, minus 20 %"). */
function coveredByYearWithDiscount(target: ClaimTarget, usable: readonly Operand[]): boolean {
  for (const price of usable) {
    if (price.percent) continue;
    const year: Operand = { value: price.value * MONTHS_PER_YEAR.value, percent: false };
    for (const percent of usable) {
      if (
        percent.percent &&
        stepResults(year, percent, false).some(([value, isPercent]) =>
          target.matches(value, isPercent)
        )
      )
        return true;
    }
  }
  return false;
}

/** Tool-result figures by line; an empty line separates two results. */
export type EvidencePassages = readonly Operand[][];

const MAX_FIGURES_PER_LINE = 8; // @provenance cap
const PASSAGE_LINES = 2;
/** A read view's line number ("43: …") or a sheet's row label ("| 7 (hidden) |") is an address, not a figure. */
const LINE_LABEL_RE = /^\s*(?:\d+:\s|\|\s*\d+(?:\s*\([^)|]*\))?\s*\|)/;

export function textOperands(text: string): Operand[] {
  return numberTokens(text).flatMap((token) =>
    token.values.map((value) => ({ value, percent: token.percent }))
  );
}

export function buildEvidencePassages(
  texts: readonly string[],
  keep: (operand: Operand) => boolean = usableOperand
): EvidencePassages {
  const lines: Operand[][] = [];
  for (const text of texts) {
    for (const line of text.split("\n")) {
      lines.push(
        textOperands(line.replace(LINE_LABEL_RE, "|")).filter(keep).slice(0, MAX_FIGURES_PER_LINE)
      );
    }
    lines.push([]);
  }
  return lines;
}

/** One step on two figures of one passage (this line and the next). */
export function coveredByPassage(
  target: ClaimTarget,
  passages: EvidencePassages,
  multiplicative = false
): boolean {
  for (let i = 0; i < passages.length; i++) {
    if (passages[i]!.length === 0) continue;
    const window = passages.slice(i, i + PASSAGE_LINES).flat();
    if (window.length >= 2 && coveredByPairs(target, window, multiplicative)) return true;
  }
  return false;
}

const PRODUCT_RE =
  /([\d.,'’\u202f\u00a0]*\d)\s*(?:%|€|EUR|USD|CHF|\$|£)?(?:\s*\/\s*\p{L}+)?\s*[×x*·]\s*([\d.,'’\u202f\u00a0]*\d)/gu;

/** A multiplication the line writes out ("215 €/Monat × 12 = 2.580 €"). */
export function coveredByWrittenProduct(target: ClaimTarget, line: string): boolean {
  for (const match of line.matchAll(PRODUCT_RE)) {
    for (const a of writtenValues(match[1]!))
      for (const b of writtenValues(match[2]!)) if (target.matches(a * b, false)) return true;
  }
  return false;
}
