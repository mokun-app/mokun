/** Harness blocks (stop lines, still-open note) in German (display catalog). */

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
const AGAIN = "Mach weiter, wenn du einen anderen Ansatz versuchen willst.";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "fehlerhafte Tool-Aufruf-Ausgaben";
    case "repetitive_output":
      return "sich wiederholende Ausgaben";
    case "forbidden_write_paths":
      return "verbotene Schreibpfade mitten im Stream";
    case "fabricated_tool_results":
      return "erfundene Tool-Ergebnisse";
    case "tool_call_json":
      return "ungültiges Tool-Aufruf-JSON";
    case "context_window_full":
      return "ein Kontextfenster ohne Platz für eine Antwort";
    case "provider_transport":
      return "Verbindungsabbrüche zum Anbieter";
    case "provider_rate_limit":
      return "Anfragelimits des Anbieters";
    case "provider_rejection":
      return "Ablehnungen der Anfrage durch den Anbieter";
    case "cutoff_calls":
      return `abgeschnittene ${c.tool}-Aufrufe`;
    case "truncated_writes":
      return `abgeschnittene Schreibvorgänge in ${c.path ?? "die Zieldatei"}`;
  }
}

export const HARNESS_BLOCKS_DE: HarnessBlockCatalog = {
  stop: stopLines({
    verification_failing: (a) =>
      withCount(
        a,
        "attempts",
        (n) =>
          `Die Prüfung schlägt nach ${n} ${pl(n, "Versuch", "Versuchen")} weiterhin fehl – nicht als erledigt gemeldet. Mach mit der nächsten Nachricht weiter, wenn du weitere Korrekturen willst.`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) =>
          `Mokun hat angehalten, ohne Fertigstellung zu melden, weil ein Ergebnis nach ${n} ${pl(n, "Wiederholung", "Wiederholungen")} unvollständig blieb.`
      ),
    project_hook: () =>
      "Mokun hat angehalten, weil ein Projekt-Hook die Fortsetzung blockiert hat.",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `Maximale Anzahl an Durchgängen erreicht (${n}).\n\nDie Arbeit ist pausiert, nicht fehlgeschlagen. Ich habe sauber angehalten, bevor ich einen weiteren Modellaufruf gemacht habe.\nSag mir, dass ich weitermachen soll, und ich setze beim aktuellen Stand des Projekts fort, lese nur die für den nächsten Schritt nötigen Dateien erneut und mache weiter.`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) =>
          `Mokun hat angehalten – wiederholt ${cause(c)}, und die Wiederherstellung konnte es nicht beheben.`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun pausiert nach ${n} wiederholten Wiederherstellungsversuchen für ${stopText(a, "tool") ?? "denselben Tool-Aufruf"}. ${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) => `Mokun pausiert nach ${n} wiederholten Denk-/Tool-Zyklen. ${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `Mokun pausiert nach ${n} leeren ${pl(n, "Antwort", "Antworten")}. Mach weiter, wenn du es erneut versuchen willst.`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun pausiert, nachdem ${n} Tool-Batches von Sicherheits- oder Bereichsprüfungen abgelehnt wurden. ${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun pausiert nach ${failures} aufeinanderfolgenden fehlgeschlagenen Tool-Batches und ${attempts} Wiederherstellungsversuchen. ${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `Mokun pausiert, weil Tool(s) ${tools} nicht wieder verfügbar gemacht werden konnten (Aktualisierungsbudget aufgebraucht). Mach weiter, wenn du es mit einem der aktuell verfügbaren Tools erneut versuchen willst.`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "Die Antwort wurde am Ausgabelimit abgeschnitten. Bitte Mokun, fortzufahren, wenn du den Rest brauchst."
      : `Durchlauf abgebrochen; ${n.count} ${n.count === 1 ? "laufender Shell-Befehl" : "laufende Shell-Befehle"} gestoppt.`,
  openWork: openWorkLines({
    heading: "**Nach dieser Antwort noch offen:**",
    more: (n) => `…und ${n} weitere`,
    status: {
      pending: "offen",
      in_progress: "in Arbeit",
      completed: "erledigt",
      cancelled: "abgebrochen"
    }
  })
};
