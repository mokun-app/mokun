import type { AgentDiagnosticWords } from "./agent-diagnostic-text-types.js";

/** Diagnostic sentences and row status labels in the catalog language "fr". */
export const AGENT_DIAGNOSTIC_TEXT_FR: AgentDiagnosticWords = {
  problems: {
    needs_trust: {
      text: "Vous n’avez pas encore fait confiance à cette automatisation. Examinez-la et faites-lui confiance pour qu’elle puisse s’exécuter.",
      short: "Ouvrez l’automatisation sur votre {host} et faites-lui d’abord confiance."
    },
    model_no_endpoint: {
      text: "Aucune adresse de serveur n’est définie pour le modèle {subject}.",
      short: "Le modèle est inaccessible."
    },
    model_unreachable: {
      text: "Le modèle {subject} est injoignable.",
      short: "Le modèle est inaccessible."
    },
    mcp_not_connected: {
      text: "{subject} n’est pas connecté.",
      short: "Une connexion nécessaire à l’automatisation n’est pas connectée."
    },
    script_not_granted: {
      text: "La commande {subject} n’est pas autorisée sans surveillance.",
      short: "Sa commande n’est pas autorisée sans surveillance. Autorisez-la sur votre {host}."
    },
    folder_missing: {
      text: "Le dossier {subject} n’existe pas.",
      short: "Un dossier surveillé par l’automatisation est introuvable ou illisible."
    },
    folder_unreadable: {
      text: "Mokun ne peut pas lire le dossier {subject}.",
      short: "Un dossier surveillé par l’automatisation est introuvable ou illisible."
    },
    agent_busy: { text: "L’exécution précédente est encore en cours." },
    lane_busy: { text: "Une autre exécution utilise le même modèle." },
    queue_removed: { text: "Cette exécution en file d’attente a été retirée avant de démarrer." },
    check_failed_again: {
      text: "La vérification {subject} a de nouveau échoué après cette exécution.",
      short: "Une vérification a de nouveau échoué après cette exécution."
    },
    missed: { text: "Mokun n’était pas lancé à l’heure prévue." },
    start_failed: { text: "L’exécution n’a pas pu être démarrée." }
  },
  unknown: "Mokun ne peut pas démarrer cette automatisation pour le moment.",
  skippedMissed: "Ignoré : Mokun n’était pas lancé à l’heure prévue.",
  skippedBusy: "Ignoré : l’exécution précédente était encore en cours.",
  missedBecause: "Manquée : {cause}",
  deliveryFailed: "Impossible d’enregistrer la réponse dans un fichier : {detail}",
  deliveryFailedShort: "Impossible d’enregistrer la réponse dans un fichier.",
  status: {
    waiting: "En attente de votre réponse",
    needs_trust: "Attend votre confiance",
    failed: "Échec",
    paused: "En pause",
    needs_fix: "À corriger",
    running: "En cours d’exécution",
    completed: "Terminé",
    cancelled: "Arrêté",
    idle: "Pas encore exécuté"
  }
};
