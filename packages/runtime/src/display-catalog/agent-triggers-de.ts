import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "de". */
export const AGENT_TRIGGER_TEXT_DE: AgentTriggerWords = {
  everyHour: "Stündlich",
  everyHours: "Alle {n} Stunden",
  everyHoursRestart: "Alle {n} Stunden ab {time}, startet jeden Tag neu",
  everyMinutes: "Alle {n} Minuten",
  daily: "Täglich um {time}",
  weekdays: "Werktags um {time}",
  weekly: "Jeden {days} um {time}",
  once: "Einmalig am {date} um {time}",
  monthly: "Am {day}. jedes Monats um {time}",
  monthlyWhereExists: "Am {day}. jedes Monats, der diesen Tag hat, um {time}",
  custom: "Eigener Zeitplan: {expr}",
  folderPattern: "Neue {pattern} in {folder}",
  folderAny: "Neue Dateien in {folder}",
  recursive: " (mit Unterordnern)",
  pullRequest: {
    name: "Pull Request: ",
    opened: "geöffnet",
    checkFailed: "Check fehlgeschlagen",
    commented: "kommentiert",
    mine: " (nur meine)"
  },
  separator: ", ",
  lastSeparator: " und "
};
