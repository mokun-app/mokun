/** Harness blocks (stop lines, still-open note) in Spanish (display catalog). */

import type { StreamStopCause } from "../../harness-stop.js";
import {
  openWorkLines,
  stopLines,
  stopText,
  withCount,
  withCounts,
  withStreamCause,
  type HarnessBlockCatalog
} from "./harness-block-catalog-types.js";

const pl = (count: number, one: string, other: string): string => (count === 1 ? one : other);
const AGAIN = "Continúa si quieres probar otro enfoque.";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "salidas de llamadas a herramientas defectuosas";
    case "repetitive_output":
      return "salidas repetitivas";
    case "forbidden_write_paths":
      return "rutas de escritura prohibidas durante la transmisión";
    case "fabricated_tool_results":
      return "resultados de herramientas inventados";
    case "tool_call_json":
      return "JSON de llamadas a herramientas no válido";
    case "context_window_full":
      return "ventana de contexto sin espacio para una respuesta";
    case "provider_transport":
      return "interrupciones de conexión con el proveedor";
    case "provider_rate_limit":
      return "límites de solicitudes del proveedor";
    case "provider_rejection":
      return "rechazos de la solicitud por parte del proveedor";
    case "cutoff_calls":
      return `llamadas a ${c.tool} cortadas`;
    case "truncated_writes":
      return `escrituras truncadas en ${c.path ?? "el archivo de destino"}`;
  }
}

export const HARNESS_BLOCKS_ES: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) =>
          `La verificación sigue fallando tras ${n} ${pl(n, "intento", "intentos")}; no se da por terminado. Continúa en el siguiente mensaje si quieres más correcciones.`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) =>
          `Mokun se detuvo sin dar el trabajo por terminado porque un entregable siguió incompleto tras ${n} ${pl(n, "reintento", "reintentos")}.`
      ),
    project_hook: () => "Mokun se detuvo porque un hook del proyecto bloqueó la continuación.",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `Se alcanzó el límite máximo de pasos (${n}).\n\nEl trabajo está en pausa, no ha fallado. Me detuve limpiamente antes de hacer otra llamada al modelo.\nPídeme que continúe y retomaré desde el estado actual del proyecto, releeré solo los archivos necesarios para el siguiente paso y seguiré.`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) =>
          `Mokun se detuvo: problema repetido (${cause(c)}) que la recuperación no pudo resolver.`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun se pausó tras ${n} intentos de recuperación repetidos para ${stopText(a, "tool") ?? "la misma llamada a herramienta"}. ${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) => `Mokun se pausó tras ${n} ciclos repetidos de razonamiento/herramientas. ${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `Mokun se pausó tras ${n} ${pl(n, "respuesta vacía", "respuestas vacías")}. Continúa si quieres volver a intentarlo.`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun se pausó después de que las comprobaciones de seguridad o de alcance rechazaran ${n} lotes de herramientas. ${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun se pausó tras ${failures} lotes de herramientas fallidos consecutivos y ${attempts} intentos de recuperación. ${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `Mokun se pausó porque no se pudieron volver a poner a disposición las herramientas ${tools} (presupuesto de actualización agotado). Continúa si quieres volver a intentarlo con una de las herramientas disponibles.`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "La respuesta se cortó en el límite de salida. Pide a Mokun que continúe si necesitas el resto."
      : `Ejecución cancelada; se ${n.count === 1 ? "detuvo" : "detuvieron"} ${n.count} ${n.count === 1 ? "comando" : "comandos"} de shell en curso.`,
  openWork: openWorkLines({
    heading: "**Aún pendiente tras esta respuesta:**",
    more: (n) => `…y ${n} más`,
    status: {
      pending: "pendiente",
      in_progress: "en curso",
      completed: "hecho",
      cancelled: "cancelado"
    }
  })
};
