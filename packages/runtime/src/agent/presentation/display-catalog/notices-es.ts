/** Notice texts in Spanish (display catalog). */

import { displayInline } from "../../../skills/skill-hook-display.js";
import {
  checkpointParts,
  compactedCount,
  consentParts,
  discardParts,
  migrationFailedParts,
  newerDatabaseParts,
  portBusyParts,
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
  sessionRequestParts
} from "./notice-catalog-types.js";
import { renderStepPhrase } from "./step-phrases.js";

const plural = (count: number, one: string, other: string): string => (count === 1 ? one : other);

const START_FAILED: StartFailedTitles = {
  stream: "No se pudo iniciar el mensaje",
  queued_message: "No se inició el mensaje en cola",
  session_message: "No se inició el mensaje de otro chat",
  side_task: "No se inició la tarea sugerida",
  brief: "El briefing de diseño aún no se envió",
  brief_files: "No se adjuntó al briefing de diseño"
};

export const NOTICES_ES: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) => `El hook no pudo ejecutarse: su comprobación no se realizó\n${hooks}`
    ),
  hook_blocked_prompt: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) => `Un hook del proyecto bloqueó el mensaje: ${reason}`
    ) ?? "Un hook del proyecto bloqueó el mensaje.",
  hook_blocked_steer: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) =>
        `Un hook del proyecto bloqueó el mensaje enviado durante la ejecución: ${reason}`
    ) ?? "Un hook del proyecto bloqueó el mensaje enviado durante la ejecución.",
  hook_message: (a) => withTexts(a, ["message"], ({ message }) => `Hook del proyecto: ${message}`),
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "el paquete cambió después de que la pregunta lo mostrara"
        : p.reason === "unpinnable"
          ? `Mokun no pudo fijar el paquete (${p.detail})`
          : `Mokun no pudo copiar el paquete (${p.detail})`;
    return `Skill «${displayInline(p.skill, 120)}»: sus hooks siguen desactivados: ${displayInline(why, 400)}. No se aprobó nada; Mokun volverá a preguntar la próxima vez que se active el skill.`;
  },
  start_failed: (a) => {
    const p = startFailedParts(a);
    return p && `${START_FAILED[p.source]}: ${p.detail}`;
  },
  run_failed: (a) => renderStepPhrase("es", a.copy) ?? textArg(a, "detail"),
  turn_discarded: (a) => {
    const p = discardParts(a);
    if (!p) return undefined;
    if (p.variant === "reason") return renderStepPhrase("es", p.copy) ?? p.reason;
    if (p.variant === "provider_retry") {
      const lead = {
        stream_dropped: "Se cortó la conexión con el proveedor",
        rate_limited: "Se alcanzó el límite de solicitudes del proveedor",
        not_serving: "El proveedor no responde"
      }[p.failure];
      return `${lead}. Mokun reintentará en ${p.seconds} s (intento ${p.attempt}/${p.limit}).`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `El proveedor pidió esperar ${p.seconds} s antes de la siguiente solicitud, más de los ${p.maxSeconds} s que espera Mokun.`;
    }
    if (p.variant === "retrying") return `Mokun está reintentando este paso (${p.code}).`;
    return p.code === undefined
      ? "Mokun descartó la respuesta ya completa y está reintentando este paso."
      : `Mokun descartó la respuesta ya completa (${p.code}) y está reintentando este paso.`;
  },
  resuming: () => "↻ Reanudando la tarea…",
  run_interrupted: () =>
    "⚠ La sesión anterior se interrumpió (el proceso falló o se cerró a la fuerza). Puede faltar parte de la última respuesta.",
  compaction_no_history: () =>
    "Todavía no hay historial que compactar. Continúa la conversación y vuelve a ejecutar /compact.",
  compaction_busy: () =>
    "No se puede compactar mientras un paso está en curso. Detenlo o espera a que termine y luego ejecuta /compact.",
  compaction_done: (a) =>
    a.compacted === true
      ? "Contexto compactado. Los pasos anteriores se condensaron en un resumen de contexto. Los pasos recientes se conservaron; vuelve a leer los archivos si necesitas su contenido exacto anterior."
      : "Nada que compactar: no hay suficiente contexto anterior más allá de la parte reciente que se conserva.",
  compaction_failed: (a) => withTexts(a, ["error"], ({ error }) => `Error al compactar: ${error}`),
  context_compacted: (a) => {
    if (a.status === "running") return "Compactando el contexto…";
    if (a.status === "failed") return "Error al compactar el contexto";
    const n = compactedCount(a);
    return n === undefined
      ? "Contexto compactado"
      : `Contexto compactado · ${n} ${n === 1 ? "mensaje" : "mensajes"}`;
  },
  agent_started: (a) =>
    withTexts(
      a,
      ["title"],
      ({ title }) => `Automatización «${displayInline(title, 120)}» iniciada`
    ),
  session_request_unanswered: (a) => {
    const p = sessionRequestParts(a);
    const how =
      p &&
      (
        {
          completed: "su ejecución terminó",
          blocked: "su ejecución fue bloqueada",
          failed: "su ejecución falló",
          cancelled: "su ejecución se detuvo",
          ended: "su ejecución terminó"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `«${displayInline(p.chat, 120)}»`;
    return `${chat} no respondió a tu solicitud: ${how}.`;
  },
  session_request_waiting: (a) => {
    const p = sessionRequestParts(a);
    const what =
      p &&
      (
        { permission: "una petición de permiso", answer: "una pregunta" } as Record<
          string,
          string | undefined
        >
      )[p.reason];
    if (!p || what === undefined) return undefined;
    const chat = `«${displayInline(p.chat, 120)}»`;
    return `${chat} está detenido en tu solicitud: espera que respondas ${what}.`;
  },
  agent_script_result: (a) => {
    const p = scriptResultParts(a);
    return (
      p &&
      `Script finalizado (código de salida ${p.exitCode})\n\n${scriptBlock(p.command, p.output)}`
    );
  },
  session_restored: (a) => {
    const p = sessionParts(a);
    return (
      p &&
      `Chat ${p.session} restaurado (${p.messages} ${plural(p.messages, "mensaje", "mensajes")}).`
    );
  },
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      `⏪ Punto de control restaurado: ${p.filesChanged} ${plural(p.filesChanged, "cambio de archivo deshecho", "cambios de archivo deshechos")} en ${p.runs} ${plural(p.runs, "ejecución", "ejecuciones")}` +
      (p.rewound ? ", conversación rebobinada" : "") +
      (p.files !== undefined ? `. ⚠️ No restaurado: ${p.files}` : ".") +
      (p.shellRan
        ? " ⚠️ En las ejecuciones deshechas también se ejecutaron comandos de shell; los cambios de archivo que hicieron NO se deshicieron."
        : "")
    );
  },
  command_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `El comando /${command} ya no está disponible.`),
  mcp_prompt_unavailable: (a) =>
    withTexts(
      a,
      ["command"],
      ({ command }) => `El prompt MCP /${command} no está disponible aquí.`
    ),
  mcp_prompt_failed: (a) =>
    withTexts(
      a,
      ["command", "error"],
      ({ command, error }) => `Falló el prompt MCP /${command}: ${error}`
    ),
  mcp_callback_port_busy: (a) => {
    const p = portBusyParts(a);
    return (
      p &&
      `Servidor MCP ${p.server}: el puerto ${p.port} está ocupado, así que el inicio de sesión usa otro puerto. Si el servidor solo acepta un URI de redirección, cierra la app que usa el puerto ${p.port} o cambia callbackPort.`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `El conector ${p.server} no pudo usar su inicio de sesión guardado porque el almacén seguro del sistema no estaba disponible. El inicio de sesión guardado se conserva; si sigue igual, inicia sesión de nuevo desde la página de conectores.`
        : `El conector ${p.server} necesita que inicies sesión de nuevo. Mokun no abrió ningún navegador; inicia sesión desde la página de conectores.`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} estaba dañado y se movió a ${p.movedTo} (conservado sin cambios). ${p.recovered ? "Mokun recuperó lo legible en un archivo nuevo." : "Mokun creó un archivo nuevo y vacío."}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} procede de un Mokun más reciente (esquema ${p.found}; esta versión entiende hasta ${p.supported}). Se abre solo para lectura y no se modifica. Actualiza Mokun para usarlo por completo.`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `Falló la actualización de ${p.database}: ${p.error}. ${p.backup ? `Hay una copia anterior a la actualización en ${p.backup}.` : "No se pudo crear una copia."} Los datos no se modificaron; Mokun lo intentará de nuevo en el próximo inicio.`
    );
  }
};
