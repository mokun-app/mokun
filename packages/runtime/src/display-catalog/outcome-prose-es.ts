/** Outcome prose in Spanish (display catalog). */

import type { OutcomeProseTable } from "./outcome-prose-en.js";

export const OUTCOME_PROSE_ES: OutcomeProseTable = {
  "outcome.results": (a) => (a.count === 1 ? "1 resultado" : `${a.count} resultados`),
  "outcome.matches": (a) => (a.count === 1 ? "1 coincidencia" : `${a.count} coincidencias`),
  "outcome.files": (a) => (a.count === 1 ? "1 archivo" : `${a.count} archivos`),
  "outcome.entries": (a) => (a.count === 1 ? "1 entrada" : `${a.count} entradas`),
  "outcome.errors": (a) => (a.count === 1 ? "1 error" : `${a.count} errores`),
  "outcome.warnings": (a) => (a.count === 1 ? "1 advertencia" : `${a.count} advertencias`),
  "outcome.findings": (a) => (a.count === 1 ? "1 hallazgo" : `${a.count} hallazgos`),
  "outcome.records": (a) => (a.count === 1 ? "1 registro" : `${a.count} registros`),
  "outcome.pages": (a) => (a.count === 1 ? "1 página" : `${a.count} páginas`),
  "outcome.checks_passed": "{passed} de {total} superadas",
  "outcome.checks_all_passed": "las {total} superadas",
  "outcome.test_files_broken": (a) =>
    a.count === 1
      ? "1 archivo de pruebas no se pudo ejecutar"
      : `${a.count} archivos de pruebas no se pudieron ejecutar`,
  "outcome.tests_failed": (a) => (a.count === 1 ? "1 prueba falló" : `${a.count} pruebas fallaron`),
  "outcome.tests_failed_of": (a) => `Pruebas fallidas: ${a.count} de ${a.total}`,
  "outcome.tests_passed_of": (a) => `Pruebas superadas: ${a.count} de ${a.total}`,
  "outcome.not_run": "no ejecutado",
  "outcome.exit_code": "salida {code}"
};
