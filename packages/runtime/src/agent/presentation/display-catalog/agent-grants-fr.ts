import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "fr". */
export const AGENT_GRANT_TEXT_FR: AgentGrantWords = {
  none: "Sans autorisation, l’automatisation demande avant chaque action.",
  frame: "Sans vous demander, cette automatisation peut {clauses}. Tout le reste demande d’abord.",
  separator: ", ",
  lastSeparator: " et ",
  readAny: "lire n’importe quel fichier",
  readIn: "lire les fichiers de {names}",
  editAny: "modifier n’importe quel fichier",
  editIn: "modifier les fichiers de {names}",
  deleteAny: "supprimer n’importe quel fichier",
  deleteIn: "supprimer les fichiers de {names}",
  searchWeb: "chercher sur le web",
  fetchAny: "ouvrir n’importe quelle page web",
  fetchFrom: "ouvrir des pages de {names}",
  browserAny: "utiliser le navigateur sur n’importe quel site",
  browserOn: "utiliser le navigateur sur {names}",
  shellAny: "exécuter n’importe quelle commande",
  shellRun: "exécuter {names}",
  useServers: "utiliser {names}",
  useOther: "utiliser d’autres outils",
  kindRead: "Lire des fichiers",
  kindEdit: "Modifier des fichiers",
  kindDelete: "Supprimer des fichiers",
  kindSearch: "Chercher sur le web",
  kindFetch: "Ouvrir des pages web",
  kindBrowser: "Utiliser le navigateur",
  kindShell: "Exécuter une commande",
  kindServer: "Utiliser {names}",
  kindOther: "Utiliser un outil"
};
