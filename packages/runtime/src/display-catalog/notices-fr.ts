/**
 * Notice texts in French (display catalog). The space before a colon
 * is U+00A0 (no-break), as French typography sets it.
 */

import { displayInline } from "../utils/skill-hook-display.js";
import {
  checkpointParts,
  compactedCount,
  consentParts,
  discardParts,
  migrationFailedParts,
  newerDatabaseParts,
  portBusyParts,
  pullRequestCareText,
  signInParts,
  setAsideParts,
  sessionParts,
  startFailedParts,
  textArg,
  withTexts,
  type NoticeCatalog,
  type StartFailedTitles,
  scriptBlock,
  scriptResultParts,
  sessionRequestParts,
  countArg
} from "./notice-catalog-types.js";
import { renderStepPhrase } from "./step-phrases.js";

/** French singular covers 0 and 1. */
const plural = (count: number, one: string, other: string): string => (count <= 1 ? one : other);

const START_FAILED: StartFailedTitles = {
  stream: "Impossible de démarrer la réponse",
  queued_message: "Échec du message en file d’attente",
  session_message: "Échec du message d’une autre session",
  side_task: "La tâche suggérée n’a pas pu démarrer",
  pull_request: "Le travail sur la pull request n’a pas pu démarrer",
  brief: "Impossible d’envoyer le brief",
  brief_files: "Non joint au brief"
};

export const NOTICES_FR: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) => `Le hook n’a pas pu s’exécuter (sa vérification n’a pas eu lieu)\n${hooks}`
    ),
  hook_blocked_prompt: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) => `Un hook du projet a bloqué votre message\u00a0: ${reason}`
    ) ?? "Un hook du projet a bloqué votre message.",
  hook_blocked_steer: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) => `Un hook du projet a bloqué le message en file d’attente\u00a0: ${reason}`
    ) ?? "Un hook du projet a bloqué le message en file d’attente.",
  hook_message: (a) =>
    withTexts(a, ["message"], ({ message }) => `Hook du projet\u00a0: ${message}`),
  hooks_off: (a) => {
    const n = countArg(a, "count");
    if (n === undefined) return undefined;
    return n === 1
      ? "1 hook de ce projet ne s’exécute pas sans votre accord\u00a0: réglages du projet, Hooks."
      : `${n} hooks de ce projet ne s’exécutent pas sans votre accord\u00a0: réglages du projet, Hooks.`;
  },
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "le paquet a changé après son affichage dans la demande"
        : p.reason === "unpinnable"
          ? `Mokun n’a pas pu figer le paquet (${p.detail})`
          : `Mokun n’a pas pu copier le paquet (${p.detail})`;
    return `Skill «\u202f${displayInline(p.skill, 120)}\u202f»\u00a0: ses hooks restent désactivés (${displayInline(why, 400)}). Rien n’a été approuvé\u202f; Mokun vous redemandera lors de la prochaine activation du skill.`;
  },
  start_failed: (a) => {
    const p = startFailedParts(a);
    return p && `${START_FAILED[p.source]}\u00a0: ${p.detail}`;
  },
  run_failed: (a) => renderStepPhrase("fr", a.copy) ?? textArg(a, "detail"),
  turn_discarded: (a) => {
    const p = discardParts(a);
    if (!p) return undefined;
    if (p.variant === "reason") return renderStepPhrase("fr", p.copy) ?? p.reason;
    if (p.variant === "provider_retry") {
      const lead = {
        stream_dropped: "La connexion au fournisseur a été interrompue",
        rate_limited: "Limite de débit du fournisseur atteinte",
        not_serving: "Le fournisseur ne répond pas"
      }[p.failure];
      return `${lead}. Nouvelle tentative dans ${p.seconds}\u00a0s (essai ${p.attempt}/${p.limit}).`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `Le fournisseur demande d’attendre ${p.seconds}\u00a0s avant la prochaine requête, ce qui dépasse le délai maximal de ${p.maxSeconds}\u00a0s de Mokun.`;
    }
    if (p.variant === "retrying") return `Mokun relance ce tour (${p.code}).`;
    return p.code === undefined
      ? "Mokun a retiré la réponse précédente et relance ce tour."
      : `Mokun a retiré la réponse précédente (${p.code}) et relance ce tour.`;
  },
  resuming: () => "↻ Reprise de la tâche…",
  run_interrupted: () =>
    "⚠ Mokun a été fermé avant la fin de cette réponse. Une partie peut manquer.",
  run_stopped: () => "Arrêté par vous. Ce qui a été fait jusque-là est conservé.",
  compaction_no_history: () =>
    "Aucun historique à compacter pour le moment. Poursuivez la conversation, puis relancez /compact.",
  compaction_busy: () =>
    "Impossible de compacter pendant qu’un tour est en cours. Arrêtez-le ou attendez la fin de la réponse, puis lancez /compact.",
  compaction_done: (a) =>
    a.compacted === true
      ? "Contexte compacté. Les tours précédents ont été condensés dans un résumé, tandis que les échanges récents sont conservés\u202f; relisez les fichiers si vous avez besoin de leur contenu exact antérieur."
      : "Rien à compacter\u00a0: il n’y a pas assez d’historique ancien au-delà de la partie récente conservée.",
  compaction_failed: (a) =>
    withTexts(a, ["error"], ({ error }) => `Échec du compactage\u00a0: ${error}`),
  context_compacted: (a) => {
    if (a.status === "running") return "Compactage du contexte…";
    if (a.status === "failed") return "Échec du compactage du contexte";
    const n = compactedCount(a);
    return n === undefined
      ? "Contexte compacté"
      : `Contexte compacté · ${n} ${n <= 1 ? "message" : "messages"}`;
  },
  agent_started: (a) =>
    withTexts(
      a,
      ["title"],
      ({ title }) => `Automatisation «\u202f${displayInline(title, 120)}\u202f» démarrée`
    ),
  session_request_unanswered: (a) => {
    const p = sessionRequestParts(a);
    const how =
      p &&
      (
        {
          completed: "son exécution est terminée",
          blocked: "son exécution a été bloquée",
          failed: "son exécution a échoué",
          cancelled: "son exécution a été arrêtée",
          ended: "son exécution s’est achevée"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `«\u202f${displayInline(p.chat, 120)}\u202f»`;
    return `${chat} n’a pas répondu à votre demande\u00a0: ${how}.`;
  },
  session_request_waiting: (a) => {
    const p = sessionRequestParts(a);
    const what =
      p &&
      (
        { permission: "une demande d’autorisation", answer: "une question" } as Record<
          string,
          string | undefined
        >
      )[p.reason];
    if (!p || what === undefined) return undefined;
    const chat = `«\u202f${displayInline(p.chat, 120)}\u202f»`;
    return `${chat} est en attente sur votre demande\u00a0: il attend votre réponse à ${what}.`;
  },
  agent_script_result: (a) => {
    const p = scriptResultParts(a);
    return (
      p && `Script terminé (code de sortie ${p.exitCode})\n\n${scriptBlock(p.command, p.output)}`
    );
  },
  session_restored: (a) => {
    const p = sessionParts(a);
    return (
      p &&
      `Session ${p.session} restaurée (${p.messages} ${plural(p.messages, "message", "messages")}).`
    );
  },
  pull_request_care: (a) =>
    pullRequestCareText(a, {
      ready: (n) => `#${n} peut être fusionnée.`,
      conflict: (n) =>
        `#${n} est en conflit avec sa branche de base. Écrivez ici comment le résoudre.`,
      merged: (n) => `#${n} a été fusionnée. Mokun ne s’en occupe plus.`,
      closed: (n) => `#${n} a été fermée. Mokun ne s’en occupe plus.`,
      stopped: (n) => `Mokun ne s’occupe plus de #${n}.`,
      stuck: (n, c) =>
        `Nouvel échec dans #${n} après une correction\u00a0: ${c}. Écrivez ici comment continuer.`
    }),
  chat_forked: (a) =>
    a.fromWorktree === true
      ? "Branche créée à partir d’un chat dans son propre worktree. Celui-ci travaille dans le dossier du projet."
      : "Branche créée à partir d’un autre chat. Les deux travaillent sur les mêmes fichiers.",
  worktree_merged: (a) =>
    `${textArg(a, "branch")} a été fusionnée dans ${textArg(a, "base")}. Ce chat travaille maintenant dans le dossier du projet.`,
  worktree_discarded: (a) =>
    "Worktree supprimé. Ce chat travaille maintenant dans le dossier du projet." +
    (a.branchKept === true ? ` La branche ${textArg(a, "branch")} est conservée.` : ""),
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      (p.filesChanged === 0
        ? "⏪ Point de contrôle restauré\u00a0: aucune modification de fichier à annuler"
        : `⏪ Point de contrôle restauré\u00a0: ${p.filesChanged} ${plural(p.filesChanged, "modification de fichier annulée", "modifications de fichiers annulées")} sur ${p.runs} ${plural(p.runs, "exécution", "exécutions")}`) +
      (p.rewound ? ", conversation rétablie à ce point" : "") +
      (p.files !== undefined ? `. ⚠️ Non restauré\u00a0: ${p.files}` : ".") +
      (p.shellRan
        ? " ⚠️ Des commandes shell ont également tourné pendant les exécutions annulées\u202f; les modifications de fichiers qu’elles ont effectuées n’ont PAS été annulées."
        : "")
    );
  },
  checkpoint_commits_stay: (a) =>
    withTexts(
      a,
      ["commits"],
      ({ commits }) => `Les commits créés depuis sont conservés\u00a0: ${commits}.`
    ),
  checkpoint_still_running: (a) =>
    withTexts(
      a,
      ["commands"],
      ({ commands }) =>
        `Toujours en cours depuis\u00a0: ${commands}. Cela peut ne pas fonctionner avec les fichiers restaurés avant un redémarrage.`
    ),
  checkpoint_kept: (a) =>
    withTexts(
      a,
      ["keptFiles"],
      ({ keptFiles }) =>
        `Vos modifications plus récentes ont été conservées dans\u00a0: ${keptFiles}`
    ),
  command_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `La commande /${command} n’est plus disponible.`),
  mcp_prompt_unavailable: (a) =>
    withTexts(
      a,
      ["command"],
      ({ command }) => `Le prompt MCP /${command} n’est pas disponible ici.`
    ),
  mcp_prompt_failed: (a) =>
    withTexts(
      a,
      ["command", "error"],
      ({ command, error }) => `Échec du prompt MCP /${command}\u00a0: ${error}`
    ),
  mcp_callback_port_busy: (a) => {
    const p = portBusyParts(a);
    return (
      p &&
      `Serveur MCP ${p.server}\u00a0: le port ${p.port} est déjà occupé, la connexion utilise donc un autre port. Si le serveur n’accepte qu’un seul URI de redirection, fermez l’application qui utilise le port ${p.port} ou modifiez callbackPort.`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `Le connecteur ${p.server} n’a pas pu accéder à sa connexion enregistrée, car le stockage sécurisé du système était indisponible. Vos identifiants restent conservés\u202f; si le problème persiste, reconnectez-vous depuis la page des connecteurs.`
        : `Le connecteur ${p.server} nécessite une nouvelle connexion. Mokun n’a pas ouvert de navigateur\u202f; reconnectez-vous depuis la page des connecteurs.`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} était endommagé et a été déplacé vers ${p.movedTo} (conservé intact). ${p.recovered ? "Mokun a récupéré les données lisibles dans un nouveau fichier." : "Mokun a créé un nouveau fichier vide."}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} provient d’une version plus récente de Mokun (schéma ${p.found}\u202f; cette version prend en charge jusqu’au schéma ${p.supported}). Il est ouvert en lecture seule et reste inchangé. Mettez Mokun à jour pour l’utiliser pleinement.`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `La mise à jour de ${p.database} a échoué\u00a0: ${p.error}. ${p.backup ? `Une copie antérieure à la mise à jour a été enregistrée dans ${p.backup}.` : "Aucune copie de sauvegarde n’a pu être créée."} Vos données n’ont pas été modifiées\u202f; Mokun réessaiera au prochain démarrage.`
    );
  }
};
