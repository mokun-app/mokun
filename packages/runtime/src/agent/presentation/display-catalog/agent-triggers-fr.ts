import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "fr". */
export const AGENT_TRIGGER_TEXT_FR: AgentTriggerWords = {
  everyHour: "Toutes les heures",
  everyHours: "Toutes les {n} heures",
  everyHoursRestart: "Toutes les {n} heures à partir de {time}, avec un nouveau départ chaque jour",
  everyMinutes: "Toutes les {n} minutes",
  daily: "Tous les jours à {time}",
  weekdays: "En semaine à {time}",
  weekly: "Chaque {days} à {time}",
  once: "Une fois le {date} à {time}",
  monthly: "Le {day} de chaque mois à {time}",
  monthlyWhereExists: "Le {day} de chaque mois qui compte ce jour, à {time}",
  custom: "Planning personnalisé : {expr}",
  folderPattern: "Nouveaux {pattern} dans {folder}",
  folderAny: "Nouveaux fichiers dans {folder}",
  recursive: " (sous-dossiers inclus)",
  separator: ", ",
  lastSeparator: " et "
};
