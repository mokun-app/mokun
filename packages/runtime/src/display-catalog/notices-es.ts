/** Notice texts in Spanish (display catalog). */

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

const plural = (count: number, one: string, other: string): string => (count === 1 ? one : other);

const START_FAILED: StartFailedTitles = {
  stream: "No se pudo iniciar el mensaje",
  queued_message: "No se pudo iniciar el mensaje en cola",
  session_message: "No se pudo iniciar el mensaje de otro chat",
  side_task: "No se pudo iniciar la tarea sugerida",
  pull_request: "No se pudo iniciar el trabajo en el pull request",
  brief: "El briefing de diseño aún no se pudo enviar",
  brief_files: "No se pudo adjuntar al briefing de diseño"
};

export const NOTICES_ES: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) => `El hook no pudo ejecutarse: no se realizó su comprobación\n${hooks}`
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
      ({ reason }) => `Un hook del proyecto bloqueó el mensaje en cola: ${reason}`
    ) ?? "Un hook del proyecto bloqueó el mensaje en cola.",
  hook_message: (a) => withTexts(a, ["message"], ({ message }) => `Hook del proyecto: ${message}`),
  hooks_off: (a) => {
    const n = countArg(a, "count");
    if (n === undefined) return undefined;
    return n === 1
      ? "1 hook de este proyecto no se ejecuta hasta que lo permitas: ajustes del proyecto, Hooks."
      : `${n} hooks de este proyecto no se ejecutan hasta que los permitas: ajustes del proyecto, Hooks.`;
  },
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "el paquete cambió después de mostrarte la confirmación"
        : p.reason === "unpinnable"
          ? `Mokun no pudo fijar el paquete (${p.detail})`
          : `Mokun no pudo copiar el paquete (${p.detail})`;
    return `Skill «${displayInline(p.skill, 120)}»: sus hooks siguen desactivados (${displayInline(why, 400)}). No se aprobó nada; Mokun volverá a preguntar la próxima vez que se active el skill.`;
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
        stream_dropped: "Se interrumpió la conexión con el proveedor",
        rate_limited: "Se alcanzó el límite de solicitudes del proveedor",
        not_serving: "El proveedor no responde"
      }[p.failure];
      return `${lead}. Mokun reintentará en ${p.seconds} s (intento ${p.attempt}/${p.limit}).`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `El proveedor pidió esperar ${p.seconds} s antes de la siguiente solicitud, más del máximo de ${p.maxSeconds} s que espera Mokun.`;
    }
    if (p.variant === "retrying") return `Mokun está reintentando este turno (${p.code}).`;
    return p.code === undefined
      ? "Mokun descartó la respuesta completada y está reintentando este turno."
      : `Mokun descartó la respuesta completada (${p.code}) y está reintentando este turno.`;
  },
  resuming: () => "↻ Reanudando la tarea…",
  run_interrupted: () =>
    "⚠ Mokun se cerró antes de terminar esta respuesta. Es posible que falte una parte.",
  run_stopped: () => "Lo detuviste tú. Lo hecho hasta ahora se conserva.",
  compaction_no_history: () =>
    "Todavía no hay historial para compactar. Continúa la conversación y vuelve a ejecutar /compact.",
  compaction_busy: () =>
    "No se puede compactar mientras hay un turno en curso. Detenlo o espera a que termine y luego ejecuta /compact.",
  compaction_done: (a) =>
    a.compacted === true
      ? "Contexto compactado. Los turnos anteriores se condensaron en un resumen de contexto. Los turnos recientes se conservaron; vuelve a leer los archivos si necesitas su contenido exacto anterior."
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
      ({ title }) => `Se inició la automatización «${displayInline(title, 120)}»`
    ),
  session_request_unanswered: (a) => {
    const p = sessionRequestParts(a);
    const how =
      p &&
      (
        {
          completed: "su ejecución terminó",
          blocked: "su ejecución quedó bloqueada",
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
        { permission: "una solicitud de permiso", answer: "una pregunta" } as Record<
          string,
          string | undefined
        >
      )[p.reason];
    if (!p || what === undefined) return undefined;
    const chat = `«${displayInline(p.chat, 120)}»`;
    return `${chat} está esperando en tu solicitud: necesita que respondas ${what}.`;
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
  pull_request_care: (a) =>
    pullRequestCareText(a, {
      ready: (n) => `#${n} se puede fusionar.`,
      conflict: (n) => `#${n} tiene conflictos con su rama base. Escribe aquí cómo resolverlos.`,
      merged: (n) => `#${n} se ha fusionado. Mokun ya no se ocupa de él.`,
      closed: (n) => `#${n} se ha cerrado. Mokun ya no se ocupa de él.`,
      stopped: (n) => `Mokun ya no se ocupa de #${n}.`,
      stuck: (n, c) =>
        `Ha vuelto a fallar en #${n} tras una corrección: ${c}. Escribe aquí cómo seguir.`
    }),
  chat_forked: (a) =>
    a.fromWorktree === true
      ? "Bifurcado de un chat con su propio worktree. Este trabaja en la carpeta del proyecto."
      : "Bifurcado de otro chat. Ambos trabajan en los mismos archivos.",
  worktree_merged: (a) =>
    `${textArg(a, "branch")} se ha fusionado en ${textArg(a, "base")}. Este chat trabaja ahora en la carpeta del proyecto.`,
  worktree_discarded: (a) =>
    "Worktree descartado. Este chat trabaja ahora en la carpeta del proyecto." +
    (a.branchKept === true ? ` La rama ${textArg(a, "branch")} se conserva.` : ""),
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      (p.filesChanged === 0
        ? "⏪ Punto de control restaurado: no había cambios de archivos que deshacer"
        : `⏪ Punto de control restaurado: ${p.filesChanged} ${plural(p.filesChanged, "cambio de archivo deshecho", "cambios de archivo deshechos")} en ${p.runs} ${plural(p.runs, "ejecución", "ejecuciones")}`) +
      (p.rewound ? ", conversación revertida" : "") +
      (p.files !== undefined ? `. ⚠️ Sin restaurar: ${p.files}` : ".") +
      (p.shellRan
        ? " ⚠️ En las ejecuciones deshechas también se ejecutaron comandos de shell; los cambios que hicieron en archivos NO se deshicieron."
        : "")
    );
  },
  checkpoint_commits_stay: (a) =>
    withTexts(
      a,
      ["commits"],
      ({ commits }) => `Los commits hechos desde entonces se conservan: ${commits}.`
    ),
  checkpoint_still_running: (a) =>
    withTexts(
      a,
      ["commands"],
      ({ commands }) =>
        `Sigue en ejecución desde entonces: ${commands}. Es posible que no funcione con los archivos restaurados hasta que se vuelva a iniciar.`
    ),
  checkpoint_kept: (a) =>
    withTexts(
      a,
      ["keptFiles"],
      ({ keptFiles }) => `Se han conservado tus cambios más recientes en: ${keptFiles}`
    ),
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
      `Servidor MCP ${p.server}: el puerto ${p.port} está ocupado, así que el inicio de sesión usará otro puerto. Si el servidor solo acepta una URI de redirección, cierra la app que usa el puerto ${p.port} o cambia callbackPort.`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `El conector ${p.server} no pudo usar tu sesión guardada porque el almacén seguro del sistema no estaba disponible. La sesión guardada se conserva; si el problema persiste, vuelve a iniciar sesión desde la página de conectores.`
        : `El conector ${p.server} necesita que vuelvas a iniciar sesión. Mokun no abrió ningún navegador; inicia sesión desde la página de conectores.`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} estaba dañado y se apartó en ${p.movedTo} (sin modificaciones). ${p.recovered ? "Mokun recuperó los datos legibles en un archivo nuevo." : "Mokun creó un archivo nuevo vacío."}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} proviene de una versión más reciente de Mokun (esquema ${p.found}; esta versión admite hasta ${p.supported}). Se abrió en modo de solo lectura y no se modificará. Actualiza Mokun para usarlo por completo.`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `Falló la actualización de ${p.database}: ${p.error}. ${p.backup ? `Se guardó una copia previa en ${p.backup}.` : "No se pudo crear una copia de respaldo."} Los datos no se modificaron; Mokun volverá a intentarlo en el próximo inicio.`
    );
  }
};
