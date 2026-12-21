/**
 * Harness blocks (stop lines, still-open note) in French (display catalog).
 * The space before a colon is U+00A0, as French typography sets it.
 */

import type { StreamStopCause } from "../../harness-stop.js";
import {
  stopLines,
  stopText,
  withCount,
  withCounts,
  withStreamCause,
  type HarnessBlockCatalog
} from "./harness-block-catalog-types.js";

/** French singular covers 0 and 1. */
const pl = (count: number, one: string, other: string): string => (count <= 1 ? one : other);
const AGAIN = "Continuez si vous souhaitez essayer une autre approche.";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "appels d’outils au format invalide";
    case "repetitive_output":
      return "réponses répétitives";
    case "forbidden_write_paths":
      return "tentatives d’écriture vers des chemins interdits en cours de réponse";
    case "fabricated_tool_results":
      return "résultats d’outils inventés";
    case "tool_call_json":
      return "JSON d’appel d’outil invalide";
    case "context_window_full":
      return "fenêtre de contexte saturée";
    case "provider_transport":
      return "coupures de connexion avec le fournisseur";
    case "provider_rate_limit":
      return "limites de débit du fournisseur";
    case "provider_rejection":
      return "rejets de la requête par le fournisseur";
    case "cutoff_calls":
      return `appels ${c.tool} tronqués`;
    case "truncated_writes":
      return `écritures tronquées ${c.path ? `dans ${c.path}` : "dans le fichier cible"}`;
  }
}

export const HARNESS_BLOCKS_FR: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) =>
          `La vérification échoue toujours après ${n} ${pl(n, "tentative", "tentatives")}\u202f; la tâche n’est pas déclarée terminée. Poursuivez au prochain message si vous souhaitez d’autres corrections.`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) =>
          `Mokun s’est arrêté sans déclarer la tâche terminée, car un livrable est resté incomplet après ${n} ${pl(n, "nouvel essai", "nouveaux essais")}.`
      ),
    project_hook: () =>
      "Mokun s’est arrêté, car un hook du projet a bloqué la poursuite de l’exécution.",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `Nombre maximal de tours atteint (${n}).\n\nLe travail est en pause, et non en échec. Je me suis arrêté proprement avant de solliciter à nouveau le modèle.\nDemandez-moi de continuer pour que je reprenne à partir de l’état actuel du projet, en ne relisant que les fichiers nécessaires à l’étape suivante.`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) =>
          `Mokun s’est arrêté après des problèmes répétés (${cause(c)}) que la récupération automatique n’a pas pu résoudre.`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun s’est mis en pause après ${n} ${pl(n, "tentative", "tentatives")} de récupération ${pl(n, "répétée", "répétées")} pour ${stopText(a, "tool") ?? "le même appel d’outil"}. ${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun s’est mis en pause après ${n} ${pl(n, "cycle répété", "cycles répétés")} de raisonnement et d’outils. ${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `Mokun s’est mis en pause après ${n} ${pl(n, "réponse vide", "réponses vides")}. Continuez si vous souhaitez réessayer.`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun s’est mis en pause après le rejet de ${n} ${pl(n, "lot", "lots")} d’outils par les contrôles de sécurité ou de périmètre. ${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun s’est mis en pause après ${failures} ${pl(failures, "lot d’outils en échec consécutif", "lots d’outils en échec consécutifs")} et ${attempts} ${pl(attempts, "tentative", "tentatives")} de récupération. ${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `Mokun s’est mis en pause, car les outils ${tools} n’ont pas pu être rétablis dans le contexte actif (budget d’actualisation épuisé). Continuez si vous souhaitez réessayer avec les outils disponibles.`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "La réponse a été interrompue à la limite de longueur de sortie. Demandez à Mokun de continuer si vous avez besoin de la suite."
      : `Exécution annulée\u202f; ${n.count} ${n.count <= 1 ? "commande shell en cours a été arrêtée" : "commandes shell en cours ont été arrêtées"}.`,
  openWork: {
    heading: "Reste à traiter après cette réponse",
    more: (n) => `… et ${n} ${n <= 1 ? "autre" : "autres"}`,
    status: {
      pending: "à faire",
      in_progress: "en cours",
      completed: "terminé",
      cancelled: "annulé",
      unverified: "non vérifié"
    }
  }
};
