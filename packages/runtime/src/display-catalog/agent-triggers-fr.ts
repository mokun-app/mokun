import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "fr". */
export const AGENT_TRIGGER_TEXT_FR: AgentTriggerWords = {
  everyHour: "Toutes les heures",
  everyHours: "Toutes les {n} heures",
  everyHoursRestart: "Toutes les {n} heures à partir de {time}, réinitialisé chaque jour",
  everyMinutes: "Toutes les {n} minutes",
  daily: "Tous les jours à {time}",
  weekdays: "En semaine à {time}",
  weekly: "Chaque {days} à {time}",
  once: "Une seule fois, le {date} à {time}",
  monthly: "Le {day} de chaque mois à {time}",
  monthlyWhereExists: "Le {day} des mois qui comportent ce jour, à {time}",
  custom: "Planification personnalisée\u00a0: {expr}",
  folderPattern: "Nouveaux fichiers {pattern} dans {folder}",
  folderAny: "Nouveaux fichiers dans {folder}",
  recursive: " (sous-dossiers inclus)",
  pullRequest: {
    name: "Pull request\u00a0: ",
    opened: "ouverte",
    checkFailed: "vérification échouée",
    commented: "commentée",
    mine: " (les miennes uniquement)"
  },
  separator: ", ",
  lastSeparator: " et "
};
