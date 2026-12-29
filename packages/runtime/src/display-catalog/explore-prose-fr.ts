/** Explore-chip prose in French (display catalog). */

import type { ExploreProseTable } from "./explore-prose-en.js";

export const EXPLORE_PROSE_FR: ExploreProseTable = {
  "explore.read": (a) =>
    Number(a.count) <= 1 ? `${a.count} fichier exploré` : `${a.count} fichiers explorés`,
  "explore.searches": (a) =>
    Number(a.count) <= 1 ? `${a.count} recherche` : `${a.count} recherches`,
  "explore.edited": (a) =>
    Number(a.count) <= 1 ? `${a.count} fichier modifié` : `${a.count} fichiers modifiés`,
  "explore.commands": (a) =>
    Number(a.count) <= 1 ? `${a.count} commande` : `${a.count} commandes`,
  "explore.history": (a) =>
    Number(a.count) <= 1
      ? `${a.count} étape dans l’historique du projet`
      : `${a.count} étapes dans l’historique du projet`,
  "explore.files": (a) => (Number(a.count) <= 1 ? `${a.count} fichier` : `${a.count} fichiers`),
  "explore.knowledge": (a) =>
    Number(a.count) <= 1 ? `${a.count} consultation` : `${a.count} consultations`,
  "explore.browser": (a) =>
    Number(a.count) <= 1
      ? `${a.count} étape dans le navigateur`
      : `${a.count} étapes dans le navigateur`,
  "explore.agents": (a) =>
    Number(a.count) <= 1 ? `${a.count} sous-agent` : `${a.count} sous-agents`,
  "explore.server": (a) =>
    Number(a.count) <= 1 ? `${a.server}, ${a.count} étape` : `${a.server}, ${a.count} étapes`,
  "explore.steps": (a) => (Number(a.count) <= 1 ? `${a.count} étape` : `${a.count} étapes`)
};
