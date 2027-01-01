/**
 * The collapsed row's result phrase (`MessagePresentation.outcome`): one short
 * counted fragment ("8 results", "2 errors · 1 warning", "5 of 6 passed",
 * "exit 1") derived from the same parsed result as the expanded body. A
 * `fields` card declares which keys are counted (`DisplayOutcomeSpec`); the
 * owned builders and the shell program count by their own rules. A tool with
 * nothing countable has no outcome, and every outcome leaves through
 * `sealStepOutcome`.
 */

import { toolDisplayCard } from "../../tools/builtin-tool-display.js";
import type {
  DisplayOutcomeSpec,
  ToolDisplayCard
} from "../../tools/definitions/tool-display-card.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import { countSearchMatchLines, HARNESS_NOTE_LINE_RE } from "./result-evidence.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { allVerifyChecks } from "./display-detail-browser.js";
import { failedItem, itemsOf, valueAt } from "./display-detail-card.js";
import { sealStepOutcome } from "./display-detail-gate.js";
import { shellExitCode } from "./display-detail-output.js";
import { webSearchHitCount } from "./display-detail-web.js";
import { testRunReport } from "./test-run-step.js";
import { readStepResult, type StepDetailInput, type StepResult } from "./display-step-result.js";

/** A step's outcome: the base-language text and the catalog phrase(s) behind it. */
export interface StepOutcome {
  text: string;
  phrase: DisplayPhrase | DisplayPhrase[];
}

type Parts = DisplayPhrase[];

/** Lines of a plain-text listing; a whole-line bracketed harness note is no entry. */
function listedLines(body: string): number {
  return body.split("\n").filter((line) => line.trim() && !HARNESS_NOTE_LINE_RE.test(line.trim()))
    .length;
}

/** The count a spec reads from the result; undefined when it holds none. */
function specCount(result: StepResult, spec: DisplayOutcomeSpec): number | undefined {
  const { record } = result;
  if (spec.format === "lines") return record ? undefined : listedLines(result.body);
  if (!record) return undefined;
  for (const key of spec.keys) {
    const value = valueAt(record, key);
    if (spec.format === "length") {
      if (Array.isArray(value)) return value.length;
    } else if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
      return value;
    }
  }
  return undefined;
}

function countedParts(result: StepResult, specs: readonly DisplayOutcomeSpec[]): Parts {
  const found = specs.flatMap((spec) => {
    const count = specCount(result, spec);
    return count === undefined ? [] : [{ spec, count }];
  });
  const shown = found.length === 1 ? found : found.filter((entry) => entry.count > 0);
  return shown.map(({ spec, count }) => phrase(spec.phrase, { count }));
}

/** "5 of 6 passed" from a checklist; "all 6 passed" when none failed. */
function checksParts(passed: number, total: number): Parts {
  if (total === 0) return [];
  return passed === total
    ? [phrase("outcome.checks_all_passed", { total })]
    : [phrase("outcome.checks_passed", { passed, total })];
}

function checklistParts(card: ToolDisplayCard, record: Record<string, unknown>): Parts {
  if (card.kind !== "fields" || !card.items?.failedWhen) return [];
  const rows = itemsOf(record, card.items);
  if (!rows) return [];
  const failed = rows.filter((row) => failedItem(row, card.items!.failedWhen!)).length;
  return checksParts(rows.length - failed, rows.length);
}

function ownedParts(input: StepDetailInput, result: StepResult): Parts {
  const { toolName } = input;
  if (toolName === "web_search") {
    const count = webSearchHitCount(result.body);
    return count > 0 ? [phrase("outcome.results", { count })] : [];
  }
  if (toolName === "workspace_search") {
    const count = countSearchMatchLines(result.body) ?? 0;
    return count > 0 ? [phrase("outcome.matches", { count })] : [];
  }
  if (toolName === "workspace_browser_verify" && result.record) {
    const checks = allVerifyChecks(result.record);
    return checksParts(checks.filter((check) => check.passed).length, checks.length);
  }
  return [];
}

function programParts(input: StepDetailInput, result: StepResult): Parts {
  if (result.record?.stopped_by_user === true) return [phrase("outcome.stopped_by_user")];
  const code = shellExitCode(input.toolName, result.body, result.record);
  return code !== undefined && code !== 0 ? [phrase("outcome.exit_code", { code })] : [];
}

function cardParts(card: ToolDisplayCard, input: StepDetailInput, result: StepResult): Parts {
  if (card.kind === "owned") return ownedParts(input, result);
  if (card.kind === "program") return programParts(input, result);
  if (card.kind !== "fields" || !card.outcome) return [];
  if (card.outcome !== "checks") return countedParts(result, card.outcome);
  return result.record ? checklistParts(card, result.record) : [];
}

/**
 * The outcome of one result, or undefined when the tool counts nothing or the
 * result says nothing countable. A failed run keeps its outcome only where its
 * body still carries the counts (a card that keeps its facts, a verify run, a
 * program's exit code).
 */
export function deriveStepOutcome(input: StepDetailInput): StepOutcome | undefined {
  const card = toolDisplayCard(input.toolName);
  if (!card) return undefined;
  const keepsBody = card.kind === "fields" || card.kind === "program";
  if (input.failed && !keepsBody && input.toolName !== "workspace_browser_verify") return undefined;
  const result = readStepResult(input.output);
  if (!result) return undefined;
  // The title of a test run already counts its tests.
  if (testRunReport(input, result)) return undefined;
  const parts = cardParts(card, input, result);
  const [first, ...rest] = parts;
  if (!first) return undefined;
  const joined = rest.length === 0 ? first : parts;
  const text = sealStepOutcome(renderBasePhrase(joined));
  return text === undefined ? undefined : { text, phrase: joined };
}
