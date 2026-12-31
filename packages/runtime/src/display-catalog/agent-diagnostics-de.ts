import type { AgentDiagnosticWords } from "./agent-diagnostic-text-types.js";

/** Diagnostic sentences and row status labels in the catalog language "de". */
export const AGENT_DIAGNOSTIC_TEXT_DE: AgentDiagnosticWords = {
  problems: {
    needs_trust: {
      text: "Du hast dieser Automation noch nicht vertraut. Prüfe sie und vertraue ihr, damit sie laufen kann.",
      short: "Öffne die Automation auf deinem {host} und vertraue ihr zuerst."
    },
    model_no_endpoint: {
      text: "Für das Modell {subject} ist keine Serveradresse eingestellt.",
      short: "Das Modell ist nicht erreichbar."
    },
    model_unreachable: {
      text: "Das Modell {subject} ist nicht erreichbar.",
      short: "Das Modell ist nicht erreichbar."
    },
    mcp_not_connected: {
      text: "{subject} ist nicht verbunden.",
      short: "Eine Verbindung, die die Automation braucht, ist nicht verbunden."
    },
    script_not_granted: {
      text: "Der Befehl {subject} ist ohne dich nicht erlaubt.",
      short: "Der Befehl ist ohne dich nicht erlaubt. Erlaube ihn auf deinem {host}."
    },
    folder_missing: {
      text: "Den Ordner {subject} gibt es nicht.",
      short: "Ein Ordner, den die Automation beobachtet, fehlt oder lässt sich nicht lesen."
    },
    folder_unreadable: {
      text: "Mokun kann den Ordner {subject} nicht lesen.",
      short: "Ein Ordner, den die Automation beobachtet, fehlt oder lässt sich nicht lesen."
    },
    agent_busy: { text: "Der vorherige Lauf ist noch aktiv." },
    lane_busy: { text: "Ein anderer Lauf nutzt dasselbe Modell." },
    queue_removed: { text: "Dieser eingereihte Lauf wurde entfernt, bevor er startete." },
    check_failed_again: {
      text: "Der Check {subject} ist nach diesem Lauf wieder fehlgeschlagen.",
      short: "Ein Check ist nach diesem Lauf wieder fehlgeschlagen."
    },
    missed: { text: "Mokun lief zum geplanten Zeitpunkt nicht." },
    start_failed: { text: "Der Lauf konnte nicht gestartet werden." }
  },
  unknown: "Mokun kann diese Automation gerade nicht starten.",
  skippedMissed: "Übersprungen: Mokun lief zum geplanten Zeitpunkt nicht.",
  skippedBusy: "Übersprungen: Der vorherige Lauf war noch aktiv.",
  missedBecause: "Verpasst: {cause}",
  deliveryFailed: "Die Antwort konnte nicht als Datei gespeichert werden: {detail}",
  deliveryFailedShort: "Die Antwort konnte nicht als Datei gespeichert werden.",
  status: {
    waiting: "Wartet auf dich",
    needs_trust: "Braucht dein Vertrauen",
    failed: "Fehlgeschlagen",
    paused: "Pausiert",
    needs_fix: "Braucht eine Korrektur",
    running: "Läuft",
    completed: "Fertig",
    cancelled: "Beendet",
    idle: "Noch nicht ausgeführt"
  }
};
