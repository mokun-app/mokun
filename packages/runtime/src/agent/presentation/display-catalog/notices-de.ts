/** Notice texts in German (display catalog). */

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

const START_FAILED: StartFailedTitles = {
  stream: "Nachricht konnte nicht gestartet werden",
  queued_message: "Wartende Nachricht nicht gestartet",
  session_message: "Nachricht aus anderer Sitzung nicht gestartet",
  side_task: "Vorgeschlagene Aufgabe nicht gestartet",
  brief: "Design-Briefing noch nicht gesendet",
  brief_files: "Nicht ans Design-Briefing angehängt"
};

export const NOTICES_DE: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) => `Hook konnte nicht laufen – seine Prüfung hat nicht stattgefunden\n${hooks}`
    ),
  hook_blocked_prompt: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) => `Ein Projekt-Hook hat die Eingabe blockiert: ${reason}`
    ) ?? "Ein Projekt-Hook hat die Eingabe blockiert.",
  hook_blocked_steer: (a) =>
    withTexts(
      a,
      ["reason"],
      ({ reason }) => `Ein Projekt-Hook hat die sofort gesendete Nachricht blockiert: ${reason}`
    ) ?? "Ein Projekt-Hook hat die sofort gesendete Nachricht blockiert.",
  hook_message: (a) => withTexts(a, ["message"], ({ message }) => `Projekt-Hook: ${message}`),
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "das Paket hat sich geändert, nachdem die Frage es gezeigt hat"
        : p.reason === "unpinnable"
          ? `Mokun konnte das Paket nicht festschreiben (${p.detail})`
          : `Mokun konnte das Paket nicht kopieren (${p.detail})`;
    return `Skill „${displayInline(p.skill, 120)}“: seine Hooks bleiben aus – ${displayInline(why, 400)}. Es wurde nichts freigegeben; Mokun fragt erneut, wenn der Skill das nächste Mal aktiviert wird.`;
  },
  start_failed: (a) => {
    const p = startFailedParts(a);
    return p && `${START_FAILED[p.source]}: ${p.detail}`;
  },
  run_failed: (a) => renderStepPhrase("de", a.copy) ?? textArg(a, "detail"),
  turn_discarded: (a) => {
    const p = discardParts(a);
    if (!p) return undefined;
    if (p.variant === "reason") return renderStepPhrase("de", p.copy) ?? p.reason;
    if (p.variant === "provider_retry") {
      const lead = {
        stream_dropped: "Die Verbindung zum Anbieter ist abgebrochen",
        rate_limited: "Das Anfragelimit des Anbieters ist erreicht",
        not_serving: "Der Anbieter antwortet nicht"
      }[p.failure];
      return `${lead}. Mokun versucht es in ${p.seconds} s erneut (Versuch ${p.attempt}/${p.limit}).`;
    }
    if (p.variant === "provider_wait_too_long") {
      return `Der Anbieter verlangt ${p.seconds} s Wartezeit bis zur nächsten Anfrage – länger als die ${p.maxSeconds} s, die Mokun wartet.`;
    }
    if (p.variant === "retrying") return `Mokun wiederholt diesen Durchgang – ${p.code}.`;
    return p.code === undefined
      ? "Mokun hat die fertige Antwort zurückgezogen und wiederholt diesen Durchgang."
      : `Mokun hat die fertige Antwort zurückgezogen – ${p.code} – und wiederholt diesen Durchgang.`;
  },
  resuming: () => "↻ Aufgabe wird fortgesetzt…",
  run_interrupted: () =>
    "⚠ Die vorherige Sitzung wurde unterbrochen (Prozess abgestürzt oder beendet). Teile der letzten Antwort können fehlen.",
  compaction_no_history: () =>
    "Noch kein Verlauf zum Komprimieren. Führe den Chat fort und rufe dann erneut /compact auf.",
  compaction_busy: () =>
    "Komprimieren geht nicht, solange ein Durchgang läuft. Stoppe ihn oder warte, bis er fertig ist, und rufe dann /compact auf.",
  compaction_done: (a) =>
    a.compacted === true
      ? "Kontext komprimiert. Ältere Durchgänge wurden in einer Kontextzusammenfassung gebündelt. Die letzten Durchgänge bleiben erhalten; lies Dateien erneut, wenn du ihren genauen früheren Inhalt brauchst."
      : "Nichts zu komprimieren – über das behaltene letzte Stück hinaus gibt es nicht genug älteren Kontext.",
  compaction_failed: (a) =>
    withTexts(a, ["error"], ({ error }) => `Komprimierung fehlgeschlagen: ${error}`),
  context_compacted: (a) => {
    if (a.status === "running") return "Kontext wird komprimiert…";
    if (a.status === "failed") return "Kontext-Komprimierung fehlgeschlagen";
    const n = compactedCount(a);
    return n === undefined
      ? "Kontext komprimiert"
      : `Kontext komprimiert · ${n} ${n === 1 ? "Nachricht" : "Nachrichten"}`;
  },
  agent_started: (a) =>
    withTexts(a, ["title"], ({ title }) => `Automation „${displayInline(title, 120)}“ gestartet`),
  session_request_unanswered: (a) => {
    const p = sessionRequestParts(a);
    const how =
      p &&
      (
        {
          completed: "der Lauf ist beendet",
          blocked: "der Lauf wurde blockiert",
          failed: "der Lauf ist fehlgeschlagen",
          cancelled: "der Lauf wurde gestoppt",
          ended: "der Lauf ist zu Ende"
        } as Record<string, string | undefined>
      )[p.reason];
    if (!p || how === undefined) return undefined;
    const chat = `„${displayInline(p.chat, 120)}“`;
    return `${chat} hat auf deine Anfrage nicht geantwortet: ${how}.`;
  },
  session_request_waiting: (a) => {
    const p = sessionRequestParts(a);
    const what =
      p &&
      (
        { permission: "eine Freigabe-Frage", answer: "eine Rückfrage" } as Record<
          string,
          string | undefined
        >
      )[p.reason];
    if (!p || what === undefined) return undefined;
    const chat = `„${displayInline(p.chat, 120)}“`;
    return `${chat} hängt an deiner Anfrage: Dort wartet ${what} auf deine Antwort.`;
  },
  agent_script_result: (a) => {
    const p = scriptResultParts(a);
    return p && `Skript beendet (Exit-Code ${p.exitCode})\n\n${scriptBlock(p.command, p.output)}`;
  },
  session_restored: (a) => {
    const p = sessionParts(a);
    return (
      p &&
      `Sitzung ${p.session} wiederhergestellt (${p.messages} ${p.messages === 1 ? "Nachricht" : "Nachrichten"}).`
    );
  },
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      `⏪ Checkpoint wiederhergestellt – ${p.filesChanged} ${p.filesChanged === 1 ? "Dateiänderung" : "Dateiänderungen"} in ${p.runs} ${p.runs === 1 ? "Lauf" : "Läufen"} rückgängig gemacht` +
      (p.rewound ? ", Chat zurückgespult" : "") +
      (p.files !== undefined ? `. ⚠️ Nicht wiederhergestellt: ${p.files}` : ".") +
      (p.shellRan
        ? " ⚠️ In den rückgängig gemachten Läufen liefen auch Shell-Befehle – ihre Dateiänderungen wurden NICHT rückgängig gemacht."
        : "")
    );
  },
  command_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `Befehl /${command} ist nicht mehr verfügbar.`),
  mcp_prompt_unavailable: (a) =>
    withTexts(a, ["command"], ({ command }) => `MCP-Prompt /${command} ist hier nicht verfügbar.`),
  mcp_prompt_failed: (a) =>
    withTexts(
      a,
      ["command", "error"],
      ({ command, error }) => `MCP-Prompt /${command} fehlgeschlagen: ${error}`
    ),
  mcp_callback_port_busy: (a) => {
    const p = portBusyParts(a);
    return (
      p &&
      `MCP-Server ${p.server}: Port ${p.port} ist belegt, die Anmeldung nutzt deshalb einen anderen Port. Akzeptiert der Server nur eine Weiterleitungs-URI, schließe die App, die Port ${p.port} verwendet, oder ändere callbackPort.`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `Der Connector ${p.server} konnte seine gespeicherte Anmeldung nicht nutzen, weil der sichere Speicher des Systems nicht verfügbar war. Die gespeicherte Anmeldung bleibt erhalten – melde dich auf der Seite „Connectors“ neu an, falls das so bleibt.`
        : `Der Connector ${p.server} braucht eine neue Anmeldung. Mokun hat keinen Browser geöffnet – melde dich auf der Seite „Connectors“ an.`)
    );
  },
  database_set_aside: (a) => {
    const p = setAsideParts(a);
    return (
      p &&
      `${p.database} war beschädigt und wurde nach ${p.movedTo} verschoben (unverändert aufbewahrt). ${p.recovered ? "Mokun hat den lesbaren Teil in eine neue Datei übernommen." : "Mokun hat eine neue, leere Datei angelegt."}`
    );
  },
  database_newer: (a) => {
    const p = newerDatabaseParts(a);
    return (
      p &&
      `${p.database} stammt von einem neueren Mokun (Schema ${p.found}; diese Version versteht bis ${p.supported}). Sie wird nur lesend geöffnet und nicht verändert. Aktualisiere Mokun, um sie voll zu nutzen.`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `Die Aktualisierung von ${p.database} ist fehlgeschlagen: ${p.error}. ${p.backup ? `Eine Kopie von vor der Aktualisierung liegt unter ${p.backup}.` : "Es konnte keine Kopie angelegt werden."} Die Daten wurden nicht verändert; Mokun versucht es beim nächsten Start erneut.`
    );
  }
};
