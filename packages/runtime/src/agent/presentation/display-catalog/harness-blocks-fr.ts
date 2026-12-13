/**
 * Harness blocks (stop lines, still-open note) in French (display catalog).
 * The space before a colon is U+00A0, as French typography sets it.
 */

import type { StreamStopCause } from "../../harness-stop.js";
import {
  openWorkLines,
  stopLines,
  stopText,
  withCount,
  withCounts,
  withStreamCause,
  type HarnessBlockCatalog
} from "./harness-block-catalog-types.js";

/** French singular covers 0 and 1. */
const pl = (count: number, one: string, other: string): string => (count <= 1 ? one : other);
const AGAIN = "Continuez si vous voulez essayer une autre approche.";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "sorties d’appels d’outils invalides";
    case "repetitive_output":
      return "sorties répétitives";
    case "forbidden_write_paths":
      return "chemins d’écriture interdits en cours de flux";
    case "fabricated_tool_results":
      return "résultats d’outils inventés";
    case "tool_call_json":
      return "JSON d’appels d’outils invalide";
    case "context_window_full":
      return "fenêtre de contexte sans place pour une réponse";
    case "provider_transport":
      return "coupures de connexion avec le fournisseur";
    case "provider_rate_limit":
      return "limites de débit du fournisseur";
    case "provider_rejection":
      return "rejets de la requête par le fournisseur";
    case "cutoff_calls":
      return `appels ${c.tool} tronqués`;
    case "truncated_writes":
      return `écritures tronquées ${c.path ? `de ${c.path}` : "du fichier cible"}`;
  }
}

export const HARNESS_BLOCKS_FR: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) =>
          `La vérification échoue toujours après ${n} ${pl(n, "tentative", "tentatives")} — tâche non déclarée terminée. Continuez au prochain message si vous voulez d’autres corrections.`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) =>
          `Mokun s’est arrêté sans déclarer la tâche terminée, car un livrable est resté incomplet après ${n} ${pl(n, "nouvel essai", "nouveaux essais")}.`
      ),
    project_hook: () => "Mokun s’est arrêté, car un hook du projet a bloqué la suite.",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `Nombre maximal de tours atteint (${n}).\n\nLe travail est en pause, il n’a pas échoué. Je me suis arrêté proprement avant un nouvel appel au modèle.\nDemandez-moi de continuer et je reprendrai à partir de l’état actuel du projet, en relisant uniquement les fichiers nécessaires à l’étape suivante.`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) =>
          `Mokun s’est arrêté\u00a0: problème répété (${cause(c)}) que la récupération n’a pas pu résoudre.`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun s’est mis en pause après ${n} tentatives de récupération répétées pour ${stopText(a, "tool") ?? "le même appel d’outil"}. ${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) => `Mokun s’est mis en pause après ${n} cycles répétés de raisonnement/outils. ${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `Mokun s’est mis en pause après ${n} ${pl(n, "réponse vide", "réponses vides")}. Continuez si vous voulez réessayer.`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun s’est mis en pause après le rejet de ${n} lots d’outils par les contrôles de sécurité ou de périmètre. ${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun s’est mis en pause après ${failures} lots d’outils en échec consécutifs et ${attempts} tentatives de récupération. ${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `Mokun s’est mis en pause, car les outils ${tools} n’ont pas pu être remis à disposition (budget d’actualisation épuisé). Continuez si vous voulez réessayer avec l’un des outils disponibles.`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "La réponse a été coupée à la limite de sortie. Demandez à Mokun de continuer si vous avez besoin de la suite."
      : `Exécution annulée\u00a0; ${n.count} ${n.count === 1 ? "commande shell en cours arrêtée" : "commandes shell en cours arrêtées"}.`,
  openWork: openWorkLines({
    heading: "**Encore ouvert après cette réponse\u00a0:**",
    more: (n) => `…et ${n} autres`,
    status: {
      pending: "à faire",
      in_progress: "en cours",
      completed: "terminé",
      cancelled: "annulé"
    }
  })
};
