import type { AgentDiagnosticWords } from "./agent-diagnostic-text-types.js";

/** Diagnostic sentences and row status labels in the catalog language "es". */
export const AGENT_DIAGNOSTIC_TEXT_ES: AgentDiagnosticWords = {
  problems: {
    needs_trust: {
      text: "Todavía no confías en esta automatización. Revísala y confía en ella para que pueda ejecutarse.",
      short: "Abre la automatización en tu {host} y confía en ella primero."
    },
    model_no_endpoint: {
      text: "No hay dirección de servidor para el modelo {subject}.",
      short: "No se puede acceder al modelo."
    },
    model_unreachable: {
      text: "No se puede acceder al modelo {subject}.",
      short: "No se puede acceder al modelo."
    },
    mcp_not_connected: {
      text: "{subject} no está conectado.",
      short: "Una conexión que la automatización necesita no está conectada."
    },
    script_not_granted: {
      text: "El comando {subject} no está permitido sin supervisión.",
      short: "Su comando no está permitido sin supervisión. Permítelo en tu {host}."
    },
    folder_missing: {
      text: "La carpeta {subject} no existe.",
      short: "Falta una carpeta que la automatización vigila o no se puede leer."
    },
    folder_unreadable: {
      text: "Mokun no puede leer la carpeta {subject}.",
      short: "Falta una carpeta que la automatización vigila o no se puede leer."
    },
    agent_busy: { text: "La ejecución anterior sigue en curso." },
    lane_busy: { text: "Otra ejecución está usando el mismo modelo." },
    queue_removed: { text: "Esta ejecución en cola se quitó antes de empezar." },
    check_failed_again: {
      text: "La comprobación {subject} volvió a fallar después de esta ejecución.",
      short: "Una comprobación volvió a fallar después de esta ejecución."
    },
    missed: { text: "Mokun no estaba en ejecución cuando tocaba." },
    start_failed: { text: "No se pudo iniciar la ejecución." }
  },
  unknown: "Mokun no puede iniciar esta automatización ahora mismo.",
  skippedMissed: "Omitido: Mokun no estaba en ejecución cuando tocaba.",
  skippedBusy: "Omitido: la ejecución anterior seguía en curso.",
  missedBecause: "Perdida: {cause}",
  deliveryFailed: "No se pudo guardar la respuesta como archivo: {detail}",
  deliveryFailedShort: "No se pudo guardar la respuesta como archivo.",
  status: {
    waiting: "Esperando tu respuesta",
    needs_trust: "Necesita tu confianza",
    failed: "Error",
    paused: "En pausa",
    needs_fix: "Necesita un arreglo",
    running: "En ejecución",
    completed: "Listo",
    cancelled: "Terminada",
    idle: "Aún sin ejecutar"
  }
};
