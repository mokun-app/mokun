/**
 * Expanded-row detail of the `browser` pane tool and of `workspace_browser_verify`,
 * read from the JSON the tools return (`browser-pane-tool-handlers.ts`,
 * `browser-verify/verify-report.ts`).
 */

import type {
  StepDetail,
  StepDetailCheck,
  StepDetailFact
} from "../../contracts/presentation-types.js";
import { factsOfRecord, labelledFact } from "./display-detail-facts.js";
import { outputBlock, withoutOutcomeLead } from "./display-detail-output.js";
import { isRecord, asScalarString } from "../../utils/unknown-record.js";
import { truncate } from "../../utils/text-utils.js";

/** Actions whose result is where the page ended up. */
const NAVIGATION_ACTIONS: ReadonlySet<string> = new Set([
  "navigate",
  "back",
  "forward",
  "reload",
  "new_tab",
  "switch_tab",
  "wait",
  "screenshot"
]);
const PAGE_FACT_KEYS = ["url", "title", "width", "height"] as const;
/** Checks listed for one verify run. @provenance cap */
const MAX_VERIFY_CHECKS = 24;
/** One check's label, cut to a line. @provenance cap */
const MAX_CHECK_LABEL_CHARS = 120;

/** What the page returned, as the text a person reads it in. */
function pageOutputText(record: Record<string, unknown>): string | undefined {
  for (const key of ["text", "snapshot", "result"] as const) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  for (const key of ["matches", "entries"] as const) {
    const rows = record[key];
    if (!Array.isArray(rows) || rows.length === 0) continue;
    return rows.map((row) => (typeof row === "string" ? row : JSON.stringify(row))).join("\n");
  }
  return undefined;
}

export function browserDetail(
  record: Record<string, unknown> | null,
  args: Record<string, unknown> | undefined,
  previewChars: number
): StepDetail | undefined {
  if (!record) return undefined;
  const action = asScalarString(record.action ?? args?.action);
  // A batch answers with its last step's payload under `output`.
  const payload = isRecord(record.output) ? record.output : record;
  const text = pageOutputText(payload);
  const output = text === undefined ? undefined : outputBlock(text, previewChars);
  if (output) return { output };
  if (!NAVIGATION_ACTIONS.has(action)) return undefined;
  const page = Object.fromEntries(PAGE_FACT_KEYS.map((key) => [key, record[key]]));
  const facts = factsOfRecord(page);
  return facts.length > 0 ? { facts } : undefined;
}

const RESULT_LISTS = ["evaluate_results", "click_results", "keyboard_results", "fill_results"];
/** Keys a check names itself by, before the selector or expression it ran. */
const NAMED_LABEL_KEYS = ["label", "description", "name"];
const CODE_LABEL_KEYS = ["selector", "expression", "key"];
/** Why a failed check failed, cut to a line. @provenance cap */
const MAX_CHECK_NOTE_CHARS = 160;

function firstText(row: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function checkOfRow(row: Record<string, unknown>): StepDetailCheck | undefined {
  if (typeof row.success !== "boolean") return undefined;
  const named = firstText(row, NAMED_LABEL_KEYS);
  const label = named ?? firstText(row, CODE_LABEL_KEYS);
  if (!label) return undefined;
  const error = row.success ? undefined : firstText(row, ["error", "note"]);
  return {
    label: truncate(label, MAX_CHECK_LABEL_CHARS, "…"),
    passed: row.success,
    ...(named ? {} : { code: true }),
    ...(error ? { note: truncate(error, MAX_CHECK_NOTE_CHARS, "…") } : {})
  };
}

/** Every check of a verify run, in run order. */
export function allVerifyChecks(record: Record<string, unknown>): StepDetailCheck[] {
  return RESULT_LISTS.flatMap((list) => {
    const rows = record[list];
    return Array.isArray(rows)
      ? rows.flatMap((row) => (isRecord(row) ? (checkOfRow(row) ?? []) : []))
      : [];
  });
}

/** The checks shown for one verify run: failed ones first, each list in its run order, capped. */
function verifyChecks(record: Record<string, unknown>): StepDetailCheck[] {
  const checks = allVerifyChecks(record);
  const failed = checks.filter((check) => !check.passed);
  const passed = checks.filter((check) => check.passed);
  return [...failed, ...passed].slice(0, MAX_VERIFY_CHECKS);
}

/** Page, console errors and the checks of a browser verify run; the failure text when no failed check says why. */
export function verifyDetail(
  record: Record<string, unknown> | null,
  failed: boolean
): StepDetail | undefined {
  if (!record) return undefined;
  const consoleErrors = Array.isArray(record.console_errors)
    ? record.console_errors.filter((line) => typeof line === "string" && line.trim())
    : [];
  const facts: StepDetailFact[] = factsOfRecord(record);
  if (consoleErrors.length > 0) {
    facts.push(labelledFact("detail.console_errors", String(consoleErrors.length)));
  }
  const checks = verifyChecks(record);
  const summary = [record.summary, record.error, record.install_hint].find(
    (value): value is string => typeof value === "string" && value.trim().length > 0
  );
  // A failed check with its reason says why the run failed; a root cause outranks it.
  const rootCause = isRecord(record.diagnosis) && isRecord(record.diagnosis.root_cause);
  const explained = checks.some((check) => !check.passed && check.note);
  return {
    ...(facts.length > 0 ? { facts } : {}),
    ...(checks.length > 0 ? { checks } : {}),
    ...(failed && summary && (rootCause || !explained)
      ? { failure: withoutOutcomeLead(summary) }
      : {})
  };
}
