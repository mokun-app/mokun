import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "fr". */
export const AGENT_GRANT_TEXT_FR: AgentGrantWords = {
  none: "Sans autorisation, l’automatisation vous demande confirmation avant chaque action.",
  frame:
    "Sans vous demander confirmation, cette automatisation peut {clauses}. Toute autre action nécessitera votre accord.",
  separator: ", ",
  lastSeparator: " et ",
  readAny: "lire n’importe quel fichier",
  readIn: "lire les fichiers dans {names}",
  editAny: "modifier n’importe quel fichier",
  editIn: "modifier les fichiers dans {names}",
  deleteAny: "supprimer n’importe quel fichier",
  deleteIn: "supprimer les fichiers dans {names}",
  searchWeb: "effectuer des recherches sur le web",
  fetchAny: "ouvrir n’importe quelle page web",
  fetchFrom: "ouvrir des pages sur {names}",
  browserAny: "utiliser le navigateur sur n’importe quel site",
  browserOn: "utiliser le navigateur sur {names}",
  shellAny: "exécuter n’importe quelle commande",
  shellRun: "exécuter {names}",
  useServers: "utiliser {names}",
  useOther: "utiliser d’autres outils",
  kindRead: "Lire des fichiers",
  kindEdit: "Modifier des fichiers",
  kindDelete: "Supprimer des fichiers",
  kindSearch: "Rechercher sur le web",
  kindFetch: "Ouvrir des pages web",
  kindBrowser: "Utiliser le navigateur",
  kindShell: "Exécuter une commande",
  kindServer: "Utiliser {names}",
  kindOther: "Utiliser un outil"
};
