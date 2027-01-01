/** Outcome prose in French (display catalog). */

import type { OutcomeProseTable } from "./outcome-prose-en.js";

/** French counts 0 and 1 in the singular. */
const one = (count: unknown): boolean => Number(count) < 2;

export const OUTCOME_PROSE_FR: OutcomeProseTable = {
  "outcome.results": (a) => (one(a.count) ? `${a.count} résultat` : `${a.count} résultats`),
  "outcome.matches": (a) =>
    one(a.count) ? `${a.count} correspondance` : `${a.count} correspondances`,
  "outcome.files": (a) => (one(a.count) ? `${a.count} fichier` : `${a.count} fichiers`),
  "outcome.entries": (a) => (one(a.count) ? `${a.count} entrée` : `${a.count} entrées`),
  "outcome.errors": (a) => (one(a.count) ? `${a.count} erreur` : `${a.count} erreurs`),
  "outcome.warnings": (a) =>
    one(a.count) ? `${a.count} avertissement` : `${a.count} avertissements`,
  "outcome.findings": (a) => (one(a.count) ? `${a.count} constat` : `${a.count} constats`),
  "outcome.records": (a) =>
    one(a.count) ? `${a.count} enregistrement` : `${a.count} enregistrements`,
  "outcome.pages": (a) => (one(a.count) ? `${a.count} page` : `${a.count} pages`),
  "outcome.checks_passed": "{passed} sur {total} réussies",
  "outcome.checks_all_passed": "toutes réussies ({total})",
  "outcome.test_files_broken": (a) =>
    one(a.count)
      ? `${a.count} fichier de test n’a pas pu s’exécuter`
      : `${a.count} fichiers de test n’ont pas pu s’exécuter`,
  "outcome.tests_failed": (a) =>
    one(a.count) ? `${a.count} test en échec` : `${a.count} tests en échec`,
  "outcome.tests_failed_of": (a) =>
    `${a.count} ${one(a.count) ? "test" : "tests"} en échec sur ${a.total}`,
  "outcome.tests_passed_of": (a) =>
    `${a.count} ${one(a.count) ? "test réussi" : "tests réussis"} sur ${a.total}`,
  "outcome.tests_passed_skipped": (a) =>
    `${a.count} ${one(a.count) ? "test réussi" : "tests réussis"}, ${a.skipped} ${one(a.skipped) ? "ignoré" : "ignorés"}`,
  "outcome.not_run": "non exécuté",
  "outcome.exit_code": "code de sortie {code}",
  "outcome.stopped_by_user": "arrêté par vous"
};
