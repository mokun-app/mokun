import type { AgentTriggerWords } from "./agent-trigger-text-types.js";

/** The trigger phrases in the catalog language "es". */
export const AGENT_TRIGGER_TEXT_ES: AgentTriggerWords = {
  everyHour: "Cada hora",
  everyHours: "Cada {n} horas",
  everyHoursRestart: "Cada {n} horas desde las {time}, reiniciándose cada día",
  everyMinutes: "Cada {n} minutos",
  daily: "Todos los días a las {time}",
  weekdays: "De lunes a viernes a las {time}",
  weekly: "Cada {days} a las {time}",
  once: "Una vez, el {date} a las {time}",
  monthly: "El día {day} de cada mes a las {time}",
  monthlyWhereExists: "El día {day} de cada mes que lo tenga, a las {time}",
  custom: "Programación personalizada: {expr}",
  folderPattern: "Nuevos {pattern} en {folder}",
  folderAny: "Archivos nuevos en {folder}",
  recursive: " (incluidas las subcarpetas)",
  pullRequest: {
    name: "Pull request: ",
    opened: "abierto",
    checkFailed: "comprobación fallida",
    commented: "comentado",
    mine: " (solo los míos)"
  },
  separator: ", ",
  lastSeparator: " y "
};
