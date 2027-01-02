/** Notice texts in German (display catalog). */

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

const START_FAILED: StartFailedTitles = {
  stream: "Nachricht konnte nicht gestartet werden",
  queued_message: "Wartende Nachricht nicht gestartet",
  session_message: "Nachricht aus anderem Chat nicht gestartet",
  side_task: "Vorgeschlagene Aufgabe nicht gestartet",
  pull_request: "Arbeit am Pull Request nicht gestartet",
  brief: "Briefing noch nicht gesendet",
  brief_files: "Nicht ans Briefing angehängt"
};

export const NOTICES_DE: NoticeCatalog = {
  hook_not_run: (a) =>
    withTexts(
      a,
      ["hooks"],
      ({ hooks }) =>
        `Hook konnte nicht ausgeführt werden – die Prüfung hat nicht stattgefunden\n${hooks}`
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
      ({ reason }) => `Ein Projekt-Hook hat die wartende Nachricht blockiert: ${reason}`
    ) ?? "Ein Projekt-Hook hat die wartende Nachricht blockiert.",
  hook_message: (a) => withTexts(a, ["message"], ({ message }) => `Projekt-Hook: ${message}`),
  hooks_off: (a) => {
    const n = countArg(a, "count");
    if (n === undefined) return undefined;
    return n === 1
      ? "1 Hook dieses Projekts läuft erst, wenn du zustimmst: Projekteinstellungen, Hooks."
      : `${n} Hooks dieses Projekts laufen erst, wenn du zustimmst: Projekteinstellungen, Hooks.`;
  },
  skill_hook_consent: (a) => {
    const p = consentParts(a);
    if (!p) return undefined;
    const why =
      p.reason === "changed"
        ? "das Paket hat sich nach der Anzeige der Rückfrage geändert"
        : p.reason === "unpinnable"
          ? `Mokun konnte das Paket nicht festschreiben (${p.detail})`
          : `Mokun konnte das Paket nicht kopieren (${p.detail})`;
    return `Skill „${displayInline(p.skill, 120)}“: Hooks bleiben deaktiviert – ${displayInline(why, 400)}. Es wurde nichts freigegeben; Mokun fragt erneut nach, sobald der Skill wieder aktiviert wird.`;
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
      : `Mokun hat die fertige Antwort zurückgezogen (${p.code}) und wiederholt diesen Durchgang.`;
  },
  resuming: () => "↻ Aufgabe wird fortgesetzt…",
  run_interrupted: () =>
    "⚠ Mokun wurde beendet, bevor diese Antwort fertig war. Ein Teil davon kann fehlen.",
  run_stopped: () => "Von dir gestoppt. Was bis dahin erledigt war, bleibt erhalten.",
  compaction_no_history: () =>
    "Es gibt noch keinen Verlauf zum Komprimieren. Führe den Chat zuerst weiter und rufe danach erneut /compact auf.",
  compaction_busy: () =>
    "Komprimieren ist nicht möglich, solange eine Antwort läuft. Stoppe sie oder warte, bis sie fertig ist, und rufe dann /compact auf.",
  compaction_done: (a) =>
    a.compacted === true
      ? "Kontext komprimiert. Ältere Durchgänge wurden zusammengefasst; die letzten bleiben vollständig erhalten. Lies Dateien erneut ein, falls du ihren genauen früheren Inhalt brauchst."
      : "Nichts zu komprimieren – abgesehen vom aktuellen Verlauf gibt es noch nicht genug älteren Kontext.",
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
          ended: "der Lauf wurde beendet"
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
        { permission: "eine Freigabe", answer: "eine Rückfrage" } as Record<
          string,
          string | undefined
        >
      )[p.reason];
    if (!p || what === undefined) return undefined;
    const chat = `„${displayInline(p.chat, 120)}“`;
    return `${chat} wartet bei deiner Anfrage auf dich: Dort steht ${what} aus.`;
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
  pull_request_care: (a) =>
    pullRequestCareText(a, {
      ready: (n) => `#${n} kann gemergt werden.`,
      conflict: (n) =>
        `#${n} steht im Konflikt mit seinem Basis-Branch. Schreibe hier, wie er gelöst werden soll.`,
      merged: (n) => `#${n} wurde gemergt. Mokun betreut ihn nicht mehr.`,
      closed: (n) => `#${n} wurde geschlossen. Mokun betreut ihn nicht mehr.`,
      stopped: (n) => `Mokun betreut #${n} nicht mehr.`,
      stuck: (n, c) =>
        `In #${n} nach einer Korrektur erneut fehlgeschlagen: ${c}. Schreibe hier, wie es weitergehen soll.`
    }),
  chat_forked: (a) =>
    a.fromWorktree === true
      ? "Von einem Chat mit eigenem Worktree abgezweigt. Dieser hier arbeitet im Projektordner."
      : "Von einem anderen Chat abgezweigt. Beide arbeiten an denselben Dateien.",
  worktree_merged: (a) =>
    `${textArg(a, "branch")} wurde in ${textArg(a, "base")} übernommen. Dieser Chat arbeitet jetzt im Projektordner.`,
  worktree_discarded: (a) =>
    "Worktree verworfen. Dieser Chat arbeitet jetzt im Projektordner." +
    (a.branchKept === true ? ` Der Branch ${textArg(a, "branch")} ist noch da.` : ""),
  checkpoint_restored: (a) => {
    const p = checkpointParts(a);
    if (!p) return undefined;
    return (
      (p.filesChanged === 0
        ? "⏪ Checkpoint wiederhergestellt – es gab keine Dateiänderungen rückgängig zu machen"
        : `⏪ Checkpoint wiederhergestellt – ${p.filesChanged} ${p.filesChanged === 1 ? "Dateiänderung" : "Dateiänderungen"} in ${p.runs} ${p.runs === 1 ? "Lauf" : "Läufen"} rückgängig gemacht`) +
      (p.rewound ? ", Chat zurückgesetzt" : "") +
      (p.files !== undefined ? `. ⚠️ Nicht wiederhergestellt: ${p.files}` : ".") +
      (p.shellRan
        ? " ⚠️ In den rückgängig gemachten Läufen liefen auch Shell-Befehle – deren Dateiänderungen wurden NICHT rückgängig gemacht."
        : "")
    );
  },
  checkpoint_commits_stay: (a) =>
    withTexts(
      a,
      ["commits"],
      ({ commits }) => `Seitdem erstellte Commits bleiben bestehen: ${commits}.`
    ),
  checkpoint_still_running: (a) =>
    withTexts(
      a,
      ["commands"],
      ({ commands }) =>
        `Läuft seitdem weiter: ${commands}. Mit den zurückgesetzten Dateien funktioniert das eventuell erst nach einem Neustart.`
    ),
  checkpoint_kept: (a) =>
    withTexts(
      a,
      ["keptFiles"],
      ({ keptFiles }) => `Deine neueren Änderungen sind erhalten geblieben in: ${keptFiles}`
    ),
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
      `MCP-Server ${p.server}: Port ${p.port} ist belegt, daher nutzt die Anmeldung einen anderen Port. Falls der Server nur eine feste Weiterleitungs-URI akzeptiert, schließe die App auf Port ${p.port} oder ändere callbackPort.`
    );
  },
  mcp_sign_in_required: (a) => {
    const p = signInParts(a);
    return (
      p &&
      (p.reason === "key_store_locked"
        ? `Der Connector ${p.server} konnte die gespeicherte Anmeldung nicht abrufen, weil der sichere Systemspeicher nicht verfügbar war. Sie bleibt erhalten – falls das Problem bestehen bleibt, melde dich auf der Seite „Connectors“ neu an.`
        : `Für den Connector ${p.server} ist eine erneute Anmeldung nötig. Mokun hat keinen Browser geöffnet – melde dich auf der Seite „Connectors“ an.`)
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
      `${p.database} stammt aus einer neueren Mokun-Version (Schema ${p.found}; diese Version unterstützt bis Schema ${p.supported}). Die Datei wird schreibgeschützt geöffnet und nicht verändert. Aktualisiere Mokun, um sie vollständig zu nutzen.`
    );
  },
  database_migration_failed: (a) => {
    const p = migrationFailedParts(a);
    return (
      p &&
      `Die Aktualisierung von ${p.database} ist fehlgeschlagen: ${p.error}. ${p.backup ? `Eine Sicherungskopie liegt unter ${p.backup}.` : "Es konnte keine Sicherungskopie angelegt werden."} Die Daten blieben unverändert; Mokun versucht es beim nächsten Start erneut.`
    );
  }
};
