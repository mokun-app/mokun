/**
 * The result phrase a collapsed tool row shows at its right edge ("8 results",
 * "2 errors · 1 warning", "5 of 6 passed") in the base language — the English
 * source; every other language's table is typed complete over these keys. Part
 * of `StepProseKey` (`step-prose-en.ts`), rendered by the same
 * `render-phrase.ts`; counts stay args so each language applies its own plural
 * rule. Lower-case fragments: the row's own words, never a sentence.
 */

import type { PhraseTemplate } from "./step-prose-en.js";

export const OUTCOME_PROSE_EN = {
  "outcome.results": (a) => (a.count === 1 ? "1 result" : `${a.count} results`),
  "outcome.matches": (a) => (a.count === 1 ? "1 match" : `${a.count} matches`),
  "outcome.files": (a) => (a.count === 1 ? "1 file" : `${a.count} files`),
  "outcome.entries": (a) => (a.count === 1 ? "1 entry" : `${a.count} entries`),
  "outcome.errors": (a) => (a.count === 1 ? "1 error" : `${a.count} errors`),
  "outcome.warnings": (a) => (a.count === 1 ? "1 warning" : `${a.count} warnings`),
  "outcome.findings": (a) => (a.count === 1 ? "1 finding" : `${a.count} findings`),
  "outcome.records": (a) => (a.count === 1 ? "1 record" : `${a.count} records`),
  "outcome.pages": (a) => (a.count === 1 ? "1 page" : `${a.count} pages`),
  "outcome.checks_passed": "{passed} of {total} passed",
  "outcome.checks_all_passed": "all {total} passed",
  "outcome.test_files_broken": (a) =>
    a.count === 1 ? "1 test file could not run" : `${a.count} test files could not run`,
  "outcome.tests_failed": (a) => (a.count === 1 ? "1 test failed" : `${a.count} tests failed`),
  "outcome.tests_failed_of": (a) =>
    `${a.count} of ${a.total} ${a.total === 1 ? "test" : "tests"} failed`,
  "outcome.tests_passed_of": (a) =>
    `${a.count} of ${a.total} ${a.total === 1 ? "test" : "tests"} passed`,
  "outcome.tests_passed_skipped": (a) =>
    `${a.count} ${a.count === 1 ? "test" : "tests"} passed, ${a.skipped} skipped`,
  "outcome.not_run": "not run",
  "outcome.exit_code": "exit {code}",
  "outcome.stopped_by_user": "stopped by you"
} satisfies Record<string, PhraseTemplate>;

export type OutcomeProseKey = keyof typeof OUTCOME_PROSE_EN;

/** One language's outcome prose, complete over every key. */
export type OutcomeProseTable = { readonly [K in OutcomeProseKey]: PhraseTemplate };

export const OUTCOME_PROSE_REQUIRED_ARGS: Partial<Record<OutcomeProseKey, readonly string[]>> = {
  "outcome.results": ["count"],
  "outcome.matches": ["count"],
  "outcome.files": ["count"],
  "outcome.entries": ["count"],
  "outcome.errors": ["count"],
  "outcome.warnings": ["count"],
  "outcome.findings": ["count"],
  "outcome.records": ["count"],
  "outcome.pages": ["count"],
  "outcome.test_files_broken": ["count"],
  "outcome.tests_failed": ["count"],
  "outcome.tests_failed_of": ["count", "total"],
  "outcome.tests_passed_of": ["count", "total"],
  "outcome.tests_passed_skipped": ["count", "skipped"]
};
