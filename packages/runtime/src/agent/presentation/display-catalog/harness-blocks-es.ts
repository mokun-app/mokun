/** Harness blocks (stop lines, still-open note) in Spanish (display catalog). */

import type { StreamStopCause } from "../../harness-stop.js";
import {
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
      return "salidas defectuosas en llamadas a herramientas";
    case "repetitive_output":
      return "salidas repetitivas";
    case "forbidden_write_paths":
      return "rutas de escritura no permitidas durante la transmisión";
    case "fabricated_tool_results":
      return "resultados de herramientas inventados";
    case "tool_call_json":
      return "JSON no válido en llamadas a herramientas";
    case "context_window_full":
      return "ventana de contexto sin espacio para responder";
    case "provider_transport":
      return "interrupciones de conexión con el proveedor";
    case "provider_rate_limit":
      return "límites de solicitudes del proveedor";
    case "provider_rejection":
      return "rechazos de solicitudes por parte del proveedor";
    case "cutoff_calls":
      return `llamadas cortadas a ${c.tool}`;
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
          `La verificación sigue fallando tras ${n} ${pl(n, "intento", "intentos")}; el trabajo no se da por terminado. Continúa en el siguiente mensaje si quieres más correcciones.`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) =>
          `Mokun se detuvo sin dar el trabajo por terminado porque un entregable quedó incompleto tras ${n} ${pl(n, "reintento", "reintentos")}.`
      ),
    project_hook: () => "Mokun se detuvo porque un hook del proyecto bloqueó la continuación.",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `Se alcanzó el límite máximo de turnos (${n}).\n\nEl trabajo está en pausa, no falló. Me detuve de forma controlada antes de hacer otra llamada al modelo.\nPídeme que continúe para retomar desde el estado actual del proyecto: volveré a leer solo los archivos necesarios para el siguiente paso y seguiré adelante.`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) =>
          `Mokun se detuvo por un problema repetido (${cause(c)}) que la recuperación no pudo resolver.`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun se pausó tras ${n} ${pl(n, "intento repetido", "intentos repetidos")} de recuperación para ${stopText(a, "tool") ?? "la misma llamada a herramienta"}. ${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun se pausó tras ${n} ${pl(n, "ciclo repetido", "ciclos repetidos")} de razonamiento y herramientas. ${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `Mokun se pausó tras ${n} ${pl(n, "respuesta vacía", "respuestas vacías")}. Continúa si quieres intentarlo de nuevo.`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun se pausó porque las comprobaciones de seguridad o alcance rechazaron ${n} ${pl(n, "lote", "lotes")} de herramientas. ${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun se pausó tras ${failures} ${pl(failures, "lote fallido consecutivo", "lotes fallidos consecutivos")} de herramientas y ${attempts} ${pl(attempts, "intento", "intentos")} de recuperación. ${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `Mokun se pausó porque no fue posible volver a habilitar las herramientas ${tools} (se agotó el límite de actualizaciones). Continúa si quieres intentarlo de nuevo con alguna de las herramientas disponibles.`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "La respuesta se cortó al alcanzar el límite de salida. Pide a Mokun que continúe si necesitas el resto."
      : `Ejecución cancelada; se ${n.count === 1 ? "detuvo" : "detuvieron"} ${n.count} ${n.count === 1 ? "comando" : "comandos"} de shell en curso.`,
  openWork: {
    heading: "Aún pendiente tras esta respuesta",
    more: (n) => `… y ${n} más`,
    status: {
      pending: "pendiente",
      in_progress: "en curso",
      completed: "hecho",
      cancelled: "cancelado",
      unverified: "sin comprobar"
    }
  }
};
