/** Harness blocks (stop lines, still-open note) in German (display catalog). */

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
const AGAIN = "Fahre fort, wenn du einen anderen Ansatz ausprobieren möchtest.";

function cause(c: StreamStopCause): string {
  switch (c.cause) {
    case "tool_call_output":
      return "fehlerhafte Tool-Aufrufe";
    case "repetitive_output":
      return "sich wiederholende Ausgaben";
    case "forbidden_write_paths":
      return "unzulässige Schreibpfade mitten in der Antwort";
    case "fabricated_tool_results":
      return "erfundene Tool-Ergebnisse";
    case "tool_call_json":
      return "ungültiges JSON in Tool-Aufrufen";
    case "context_window_full":
      return "volles Kontextfenster ohne Platz für die Antwort";
    case "provider_transport":
      return "Verbindungsabbrüche zum Anbieter";
    case "provider_rate_limit":
      return "Anfragelimits des Anbieters";
    case "provider_rejection":
      return "abgelehnte Anfragen durch den Anbieter";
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
          `Die Prüfung schlägt auch nach ${n} ${pl(n, "Versuch", "Versuchen")} noch fehl – daher nicht als erledigt markiert. Fahre mit der nächsten Nachricht fort, wenn du weitere Korrekturen möchtest.`
      ),
    deliverable_partial: (a) =>
      withCount(
        a,
        "retries",
        (n) =>
          `Mokun hat gestoppt, ohne die Aufgabe als erledigt zu melden, weil ein Ergebnis nach ${n} ${pl(n, "Wiederholung", "Wiederholungen")} unvollständig blieb.`
      ),
    project_hook: () =>
      "Mokun hat gestoppt, weil ein Projekt-Hook das Fortfahren blockiert hat.",
    max_turns: (a) =>
      withCount(
        a,
        "maxTurns",
        (n) =>
          `Maximale Anzahl an Durchgängen erreicht (${n}).\n\nDie Arbeit ist pausiert, nicht fehlgeschlagen. Ich habe sauber angehalten, bevor ein weiterer Modellaufruf gestartet wurde.\nSage mir einfach Bescheid, wenn ich fortfahren soll – ich knüpfe direkt am aktuellen Stand des Projekts an, lese nur die für den nächsten Schritt nötigen Dateien erneut ein und arbeite weiter.`
      ),
    stream_recovery_exhausted: (a) =>
      withStreamCause(
        a,
        (c) =>
          `Mokun hat nach wiederholten Fehlern gestoppt (${cause(c)}) – eine automatische Wiederherstellung war nicht möglich.`
      ),
    repeated_tool_call: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun pausiert nach ${n} erfolglosen ${pl(n, "Wiederherstellungsversuch", "Wiederherstellungsversuchen")} für ${stopText(a, "tool") ?? "denselben Tool-Aufruf"}. ${AGAIN}`
      ),
    reasoning_cycle: (a) =>
      withCount(
        a,
        "limit",
        (n) => `Mokun pausiert nach ${n} sich wiederholenden Denk- und Tool-Zyklen. ${AGAIN}`
      ),
    empty_responses: (a) =>
      withCount(
        a,
        "count",
        (n) =>
          `Mokun pausiert nach ${n} leeren ${pl(n, "Antwort", "Antworten")}. Fahre fort, wenn du es erneut versuchen möchtest.`
      ),
    guard_rejections: (a) =>
      withCount(
        a,
        "limit",
        (n) =>
          `Mokun pausiert, weil ${n} ${pl(n, "Tool-Batch", "Tool-Batches")} von Sicherheits- oder Bereichsprüfungen abgelehnt ${pl(n, "wurde", "wurden")}. ${AGAIN}`
      ),
    tool_failures: (a) =>
      withCounts(
        a,
        ["failures", "attempts"],
        ({ failures, attempts }) =>
          `Mokun pausiert nach ${failures} fehlgeschlagenen Tool-Batches in Folge und ${attempts} ${pl(attempts, "Wiederherstellungsversuch", "Wiederherstellungsversuchen")}. ${AGAIN}`
      ),
    tool_surface_miss: (a) => {
      const tools = stopText(a, "tools");
      return (
        tools &&
        `Mokun pausiert, weil ${tools} nicht wieder bereitgestellt werden konnte (Aktualisierungsbudget aufgebraucht). Fahre fort, wenn du es mit den aktuell verfügbaren Tools erneut versuchen möchtest.`
      );
    }
  }),
  note: (n) =>
    n.code === "answer_cut_off"
      ? "Die Antwort wurde am Ausgabelimit abgeschnitten. Bitte Mokun fortzufahren, wenn du den Rest brauchst."
      : `Lauf abgebrochen; ${n.count} ${n.count === 1 ? "laufender Shell-Befehl" : "laufende Shell-Befehle"} gestoppt.`,
  openWork: {
    heading: "Nach dieser Antwort noch offen",
    more: (n) => `…und ${n} weitere`,
    status: {
      pending: "offen",
      in_progress: "in Arbeit",
      completed: "erledigt",
      cancelled: "abgebrochen",
      unverified: "nicht geprüft"
    }
  }
};
