/** Outcome prose in German (display catalog). */

import type { OutcomeProseTable } from "./outcome-prose-en.js";

export const OUTCOME_PROSE_DE: OutcomeProseTable = {
  "outcome.results": (a) => (a.count === 1 ? "1 Ergebnis" : `${a.count} Ergebnisse`),
  "outcome.matches": (a) => (a.count === 1 ? "1 Treffer" : `${a.count} Treffer`),
  "outcome.files": (a) => (a.count === 1 ? "1 Datei" : `${a.count} Dateien`),
  "outcome.entries": (a) => (a.count === 1 ? "1 Eintrag" : `${a.count} Einträge`),
  "outcome.errors": (a) => (a.count === 1 ? "1 Fehler" : `${a.count} Fehler`),
  "outcome.warnings": (a) => (a.count === 1 ? "1 Warnung" : `${a.count} Warnungen`),
  "outcome.findings": (a) => (a.count === 1 ? "1 Befund" : `${a.count} Befunde`),
  "outcome.records": (a) => (a.count === 1 ? "1 Datensatz" : `${a.count} Datensätze`),
  "outcome.pages": (a) => (a.count === 1 ? "1 Seite" : `${a.count} Seiten`),
  "outcome.checks_passed": "{passed} von {total} bestanden",
  "outcome.checks_all_passed": "alle {total} bestanden",
  "outcome.test_files_broken": (a) =>
    a.count === 1
      ? "1 Testdatei ließ sich nicht ausführen"
      : `${a.count} Testdateien ließen sich nicht ausführen`,
  "outcome.tests_failed": (a) =>
    a.count === 1 ? "1 Test fehlgeschlagen" : `${a.count} Tests fehlgeschlagen`,
  "outcome.tests_failed_of": (a) =>
    `${a.count} von ${a.total} ${a.total === 1 ? "Test" : "Tests"} fehlgeschlagen`,
  "outcome.tests_passed_of": (a) =>
    `${a.count} von ${a.total} ${a.total === 1 ? "Test" : "Tests"} bestanden`,
  "outcome.tests_passed_skipped": (a) =>
    `${a.count} ${a.count === 1 ? "Test" : "Tests"} bestanden, ${a.skipped} übersprungen`,
  "outcome.not_run": "nicht ausgeführt",
  "outcome.exit_code": "Exit-Code {code}",
  "outcome.stopped_by_user": "von dir gestoppt"
};
