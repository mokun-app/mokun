/** Status prose in German (display catalog). */

import { AGENT_REFUSAL_PROSE_DE } from "./agent-refusal-prose-de.js";
import { EXPORT_NOTE_PROSE_DE } from "./export-note-prose-de.js";
import type { StatusProseTable } from "./status-prose-en.js";

export const STATUS_PROSE_DE: StatusProseTable = {
  ...AGENT_REFUSAL_PROSE_DE,
  ...EXPORT_NOTE_PROSE_DE,
  "error.notice": "{title}: {detail}",
  "error.stopped_by_user": "Von dir gestoppt",
  "error.title.out_of_credits": "Kein Guthaben mehr",
  "error.title.rate_limited": "Zu viele Anfragen",
  "error.title.provider_unavailable": "Anbieter nicht verfügbar",
  "error.title.provider_rejected": "Anbieter hat die Anfrage abgelehnt",
  "error.title.circuit_open": "Anbieter vorübergehend pausiert",
  "error.title.invalid_layout": "Mokun hat eine ungültige Anfrage gestoppt",
  "error.title.model_output_rejected": "Die Antwort wurde abgelehnt",
  "error.title.cancelled": "Anfrage abgebrochen",
  "error.title.malformed_sse": "Die Antwort kam beschädigt an",
  "error.title.stream_stalled": "Die Antwort stockt",
  "error.title.provider_crashed": "Das Modell wurde unerwartet beendet",
  "error.title.model_unloaded": "Modell nicht geladen",
  "error.title.context_window_too_small": "Kontext des Modells zu klein",
  "error.title.deployment_not_found": "Azure-Deployment nicht gefunden",
  "error.title.local_model_failed": "Das Modell konnte nicht gestartet werden",
  "error.title.model_not_found": "Modell nicht verfügbar",
  "error.title.chatgpt_signin": "ChatGPT-Anmeldung nötig",
  "error.title.chatgpt_usage_limit": "ChatGPT-Nutzungslimit erreicht",
  "error.title.provider_unselected": "Noch kein Modell eingerichtet",
  "error.title.provider_not_set_up": "Anbieter nicht eingerichtet",
  "error.title.timeout": "Die Antwort dauert zu lange",
  "error.title.auth_failed": "Anmeldung beim Anbieter fehlgeschlagen",
  "error.title.unreachable": "Anbieter nicht erreichbar",
  "error.title.response_failed": "Antwort fehlgeschlagen",
  "error.title.request_failed": "Anfrage fehlgeschlagen",
  "error.title.request_preparation": "Anfrage konnte nicht vorbereitet werden",
  "error.detail.out_of_credits":
    "Beim gewählten Anbieter ist kein Token-Guthaben mehr übrig. Lade das Konto auf und mache dann weiter.",
  "error.detail.rate_limited":
    "Der Anbieter begrenzt gerade die Anfragen. Warte kurz und fahre dann fort.",
  "error.detail.server_error":
    "Beim Anbieter ist ein Serverfehler aufgetreten. Versuche es gleich noch einmal.",
  "error.detail.http_rejected": "Der Anbieter hat die Anfrage abgelehnt (HTTP {status}). {reason}",
  "error.detail.rejected_before_start":
    "Der Anbieter hat diese Anfrage abgelehnt, bevor die Generierung begann.",
  "error.detail.circuit_open":
    "Der Anbieter ist wiederholt ausgefallen, deshalb pausiert Mokun kurz die Anfragen.",
  "error.detail.invalid_layout":
    "Mokun hat angehalten, bevor eine Anfrage gesendet wurde, die gegen die Vorgaben des Anbieters verstößt.",
  "error.detail.model_output_rejected":
    "Der Anbieter hat die Ausgabe des Modells als ungültig abgelehnt: {reason} Fahre fort, um es erneut zu versuchen.",
  "error.detail.no_detail": "es wurden keine Details genannt.",
  "error.detail.cancelled": "Die Anfrage an den Anbieter wurde vor dem Abschluss abgebrochen.",
  "error.detail.malformed_sse":
    "Der Anbieter hat Daten gesendet, die Mokun nicht verarbeiten konnte. Fahre fort, um es erneut zu versuchen.",
  "error.detail.stream_stalled":
    "Der Anbieter hat die Übertragung der Antwort mittendrin abgebrochen. Fahre fort, um es erneut zu versuchen.",
  "error.detail.provider_crashed":
    "Das Programm, das das Modell bereitstellt, wurde während der Anfrage beendet. Starte es neu und fahre dann fort.",
  "error.detail.model_unloaded":
    "Lade das gewählte Modell beim Anbieter und versuche es dann erneut.",
  "error.detail.context_window_too_small":
    "Dieses Modell ist mit einem Kontext von {window} Token geladen; Mokun braucht für einen Chat mindestens {needed}. Lade es mit einem größeren Kontext neu (LM Studio: Context Length) oder wähle ein anderes Modell.",
  "error.detail.deployment_not_found":
    "Nimm als Modell-ID den Namen deines Azure-Deployments (Anbieter → Azure → Deployments), nicht den Modellnamen aus dem Katalog.",
  "error.detail.model_not_found":
    "Der Anbieter bietet das gewählte Modell nicht an – möglicherweise wurde es umbenannt oder eingestellt. Wähle in der Modellauswahl ein anderes Modell und sende erneut.",
  "error.detail.chatgpt_signin":
    "Öffne unter „Anbieter“ ChatGPT, wähle „Continue with ChatGPT“ und sende danach erneut.",
  "error.detail.chatgpt_usage_limit":
    "Prüfe das Limit deines ChatGPT-Abos oder das für Mokun festgelegte Limit unter „Nutzung“ in den ChatGPT-Einstellungen (chatgpt.com/settings/usage) und sende danach erneut.",
  "chatgpt.signin.signed_out":
    "Nicht bei ChatGPT angemeldet. Öffne unter „Anbieter“ ChatGPT und wähle „Continue with ChatGPT“.",
  "chatgpt.signin.needs_reauth":
    "Deine ChatGPT-Anmeldung ist abgelaufen. Öffne unter „Anbieter“ ChatGPT und melde dich erneut an.",
  "chatgpt.signin.plan_usage_disabled":
    "Die Nutzung deines ChatGPT-Abos ist für diese Anmeldung nicht aktiviert. Öffne unter „Anbieter“ ChatGPT und melde dich erneut an, um sie freizugeben.",
  "chatgpt.signin.client":
    "OpenAI hat die ChatGPT-Registrierung von Mokun abgelehnt. Melde dich ab und wieder an.",
  "chatgpt.signin.unavailable":
    "Der Anmeldedienst von OpenAI war nicht erreichbar, um die ChatGPT-Sitzung zu erneuern. Versuche es gleich noch einmal.",
  "chatgpt.signin.declined": "Die Anmeldung wurde im Browser abgelehnt.",
  "chatgpt.signin.not_finished": "Die Anmeldung wurde nicht abgeschlossen ({reason}).",
  "chatgpt.signin.timed_out": "Zeitüberschreitung bei der Anmeldung",
  "chatgpt.signin.cancelled": "Die Anmeldung wurde abgebrochen",
  "chatgpt.signin.no_client": "OpenAI hat für diese Registrierung keinen Client ausgestellt.",
  "chatgpt.signin.other_registration":
    "OpenAI hat für eine andere Registrierung geantwortet. Melde dich erneut an.",
  "chatgpt.signin.no_id_token": "OpenAI hat kein ID-Token geliefert.",
  "chatgpt.signin.other_account":
    "Das ist ein anderes ChatGPT-Konto. Melde dich zuerst ab, um das Konto zu wechseln.",
  "chatgpt.signin.exchange_refused":
    "Die Anmeldung wurde abgelehnt ({detail}). OpenAI hat für diese Anmeldung keine Token ausgestellt. Möglicherweise erlaubt das Abo oder der Workspace des Kontos die Nutzung von ChatGPT in anderen Apps nicht.",
  "chatgpt.signin.failed": "Die Anmeldung ist fehlgeschlagen: {detail}",
  "discard.steering_echo":
    "Die Antwort hat interne Steuerungshinweise wiederholt – Mokun versucht es ohne sie erneut.",
  "discard.empty_response":
    "Das Modell hat eine leere Antwort geliefert. Mokun versucht es erneut.",
  "discard.repetition_stopped":
    "Mokun hat nach wiederholt identischen Ausgaben gestoppt. Versuche es mit einer kürzeren Anweisung oder wechsle das Modell.",
  "discard.repetition_retry":
    "Mokun hat eine sich wiederholende Antwort gestoppt und wiederholt diesen Durchgang.",
  "discard.write_path":
    "Mokun hat mitten in der Antwort einen unzulässigen Schreibpfad gestoppt und lenkt um.",
  "discard.fabricated_result":
    "Mokun hat den Durchgang gestoppt: Das Modell hat begonnen, ein Tool-Ergebnis zu erfinden.",
  "discard.malformed_retry": (a) =>
    a.tools === undefined
      ? "Der Tool-Aufruf war unvollständig oder fehlerhaft. Mokun versucht es erneut."
      : `Der Tool-Aufruf war unvollständig oder fehlerhaft (${a.tools}). Mokun versucht es erneut.`,
  "discard.malformed_inband": (a) =>
    a.tools === undefined
      ? "Der Tool-Aufruf war unvollständig oder fehlerhaft. Mokun versucht es mit Tool-Syntax im Text erneut."
      : `Der Tool-Aufruf war unvollständig oder fehlerhaft (${a.tools}). Mokun versucht es mit Tool-Syntax im Text erneut.`,
  "discard.malformed_structured": (a) =>
    a.tools === undefined
      ? "Der Tool-Aufruf war unvollständig oder fehlerhaft. Mokun versucht es mit strukturierter Tool-Ausgabe erneut."
      : `Der Tool-Aufruf war unvollständig oder fehlerhaft (${a.tools}). Mokun versucht es mit strukturierter Tool-Ausgabe erneut.`,
  "discard.cut_call":
    "Der Aufruf von {tool} wurde vorzeitig abgeschnitten und nicht ausgeführt. Mokun versucht es erneut.",
  "discard.write_limit_artifact":
    "Das Schreiben der Datei hat das Token-Limit erreicht – Mokun versucht es über das Datei-Tool erneut.",
  "discard.write_limit_data":
    "Das Schreiben der Datei hat das Token-Limit erreicht – Mokun versucht es über den Pfad für strukturierte Daten erneut.",
  "discard.write_limit_replace":
    "Das Schreiben der Datei hat das Token-Limit erreicht – Mokun liest die vorhandene Datei und ersetzt gezielt stattdessen.",
  "discard.write_limit_chunked":
    "Das Schreiben der Datei hat das Token-Limit erreicht – Mokun teilt den Vorgang mit {tools} in kleinere Schritte auf.",
  "discard.stopped_mid_stream":
    "Mitten in der Antwort abgebrochen – Mokun versucht es mit einem korrigierten Ansatz erneut.",
  "discard.rejected_output": (a) =>
    `${a.tools === undefined ? "Der Anbieter hat die Modellausgabe als ungültig abgelehnt." : `Der Anbieter hat den Tool-Aufruf (${a.tools}) als ungültige Modellausgabe abgelehnt.`}${a.inband === undefined ? " Mokun versucht es erneut." : " Mokun versucht es mit Tool-Syntax im Text erneut."}`,
  "error.detail.provider_unselected": "Füge ein Modell hinzu, um Antworten zu bekommen.",
  "error.detail.provider_not_set_up": "Für diesen Anbieter ist noch keine Basis-URL eingetragen.",
  "error.detail.timeout":
    "Der Anbieter hat zu lange für die Antwort gebraucht. Fahre fort, um es erneut zu versuchen.",
  "error.detail.auth_failed":
    "Mokun konnte sich nicht beim Anbieter anmelden. Prüfe deinen API-Schlüssel oder die Verbindung unter Einstellungen › Anbieter.",
  "error.detail.provider_keys_pending":
    "Mokun hat die Anbieter-Schlüssel noch nicht aus dem Schlüsselbund erhalten. Erlaube Mokun den Zugriff auf den Schlüsselbund und sende dann erneut.",
  "error.detail.unreachable":
    "Mokun konnte den gewählten Anbieter nicht erreichen. Prüfe deine Internetverbindung oder ob dein lokaler Server läuft.",
  "error.detail.local_model_out_of_memory":
    "Es braucht mehr Arbeitsspeicher, als auf diesem Computer frei ist. Wähle eine kürzere Gesprächslänge, eine kleinere Version des Modells oder schließe andere Apps und fahre dann fort.",
  "error.detail.local_model_unsupported":
    "Die mitgelieferte Engine von Mokun kann diese Art von Modell noch nicht ausführen. Wähle ein anderes Modell.",
  "error.detail.local_model_damaged":
    "Die Datei des Modells ist beschädigt. Lösche das Modell und lade es erneut herunter.",
  "error.detail.local_model_missing":
    "Die Datei des Modells ist nicht mehr vorhanden. Schließe das Laufwerk an, auf dem sie liegt, oder lade das Modell erneut herunter.",
  "error.detail.local_model_refused_options":
    "Mit den Einstellungen für dieses Modell konnte die Engine nicht gestartet werden. Setze die Experteneinstellungen des Modells zurück oder wechsle wieder zur mitgelieferten Engine und fahre dann fort.",
  "error.detail.local_model_not_started":
    "Die Engine konnte nicht gestartet werden. Fahre fort, um es erneut zu versuchen.",
  "error.detail.unreachable_local":
    "Unter {host} antwortet kein Dienst – der lokale Modellserver läuft nicht. Starte ihn und fahre dann fort.",
  "error.detail.unreachable_host":
    "Mokun konnte {host} nicht erreichen. Prüfe deine Internetverbindung sowie die Erreichbarkeit des Anbieters und fahre dann fort.",
  "error.detail.request_failed":
    "Die Anfrage an den Anbieter ist fehlgeschlagen. Fahre fort, um es erneut zu versuchen.",
  "error.detail.request_preparation": "Mokun konnte die Anfrage nicht vorbereiten: {reason}",
  "progress.filming_frame": "Nehme Bild {index} von {count} auf",
  "progress.encoding_gif_frame": "Kodiere GIF-Bild {index} von {count}",
  "progress.encoding_video_frame": "Kodiere Videobild {index} von {count}",
  "progress.encoding_mp4": "Kodiere MP4",
  "progress.check.typecheck": "Prüfe Typen",
  "progress.check.eslint": "Prüfe Code-Stil",
  "progress.check.python_lint": "Prüfe Python-Code",
  "progress.check.node_syntax": "Prüfe Skript-Syntax",
  "progress.check.audit": "Prüfe Abhängigkeiten",
  "progress.check.test": "Führe Tests aus",
  "progress.running_named": "Führe {check} aus",
  "progress.running_check": "Führe Prüfung {check} aus",
  "progress.scanning_code_quality": "Prüfe Codequalität",
  "progress.checking_project_runs": "Prüfe, ob das Projekt läuft",
  "progress.checking_script_integration": "Prüfe Skript-Einbindung",
  "progress.starting_browser": "Starte Browser",
  "progress.loading_model_little_memory":
    "Das Modell wird geladen. Es dauert länger, weil wenig Arbeitsspeicher frei ist. Schließe andere Apps, damit es schneller geht.",
  "progress.loading_page": "Lade {page}",
  "progress.running_checks_on": (a) =>
    `Führe ${a.count} ${a.count === 1 ? "Prüfung" : "Prüfungen"} auf ${a.page} aus`,
  "progress.taking_screenshot": "Erstelle Bildschirmfoto",
  "progress.reading_scanned_pages": "Lese gescannte Seiten {range} von {total} (OCR) · {file}",
  "progress.transcribing": "Transkribiere {file}",
  "progress.converting_for_transcription": "Wandle {file} für die Transkription um",
  "progress.transcribing_percent": "Transkribiere {file} · {percent} %",
  "progress.summarizing": "Fasse {host} zusammen",
  "progress.read_pages": "{done} von {total} Seiten gelesen · {host}",
  "progress.rendering_in_browser": "Stelle {host} im Browser dar",
  "progress.loading_host": "Lade {host}",
  "progress.collecting_page": "Sammle Seite {index} von {count} · {host}",
  "progress.crawling_page": "Durchsuche Seite {index} von bis zu {max} · Tiefe {depth} · {host}",
  "progress.planning_queries": "Plane Suchanfragen",
  "progress.round_searching": (a) =>
    `Runde ${a.round} · suche „${a.query}“${Number(a.more) > 0 ? ` +${a.more} weitere` : ""}`,
  "progress.round_reading": (a) =>
    `Runde ${a.round} · lese ${a.count} ${a.count === 1 ? "Seite" : "Seiten"} (${a.hosts})`,
  "progress.round_coverage": (a) =>
    `Runde ${a.round} · prüfe Abdeckung (${a.count} ${a.count === 1 ? "Quelle" : "Quellen"} gelesen)`,
  "progress.round_reframing": "Runde {round} · formuliere das Thema neu: „{reframe}“",
  "progress.cross_checking": "Gleiche Aussagen über {count} Quellen ab",
  "resume.already_running": "Die Generierung läuft bereits.",
  "resume.nothing_to_continue": "Es gibt keine unterbrochene Generierung zum Fortsetzen.",
  "resume.load_model": "Lade das gewählte Modell, bevor du fortsetzt.",
  "resume.pick_model": "Wähle in der Modellauswahl ein anderes Modell, bevor du fortsetzt.",
  "resume.pick_provider": "Wähle in den Einstellungen einen Anbieter, bevor du fortsetzt.",
  "resume.fix_azure": "Korrigiere den Namen des Azure-Deployments, bevor du fortsetzt.",
  "resume.invalid_request": "Der Anbieter hat die Anfrage als ungültig abgelehnt.",
  "resume.fix_request": "Korrigiere die Anfrage an Anbieter/Modell, bevor du fortsetzt.",
  "advisory.inline": "{title} – {detail}",
  "advisory.kv_title":
    "KV-Cache wird nur zu {percent} % wiederverwendet – der Verlauf wird bei jedem Durchgang neu eingelesen",
  "advisory.kv_detail":
    "Bei llama-server liegt das meist an mehreren Slots: Der KV-Cache wird auf `--parallel N` aufgeteilt, sodass aufeinanderfolgende Durchgänge in verschiedenen Slots landen. Starte den Server für einen einzelnen Chat mit `--parallel 1`. Liegt die Modelldatei auf einem Netzwerk- oder externen Laufwerk, ergänze zusätzlich `--no-mmap` – das Nachladen der Gewichte über das Netz bremst den Prefill stark aus.",
  "advisory.envelope_title":
    "Der Kontext des Modells ist für Mokuns Einstellungen zu klein: {over} Token über den bereitgestellten {window} ({prompt} + {completion})",
  "advisory.envelope_detail":
    "Starte einen neuen Chat, wähle ein Modell mit größerem Kontext oder verringere die Kontextgröße unter Einstellungen › Erweitert › Kontext. Bis dahin benötigt jeder Tool-Durchgang mehr Platz, als der Server bereitstellt – er kürzt oder lehnt die Anfrage ab, und der KV-Cache geht verloren.",
  "advisory.overshoot_title":
    "Der Kontext des Modells ist für Mokuns Einstellungen zu klein: {prompt} Token eingeplant, {window} bereitgestellt",
  "advisory.overshoot_detail_lmstudio":
    "Erhöhe die Kontextlänge in den Ladeeinstellungen von LM Studio oder passe die Kontextgröße unter Einstellungen › Erweitert › Kontext nach unten an. Alternativ hilft ein Modell mit größerem Kontext.",
  "advisory.overshoot_detail_server":
    "Wähle ein Modell mit größerem Kontext, passe die Kontextgröße unter Einstellungen › Erweitert › Kontext an das Server-Limit an oder erhöhe sie direkt am Server (llama-server `--ctx-size`).",
  "advisory.underuse_title":
    "Nur {prompt} von {window} bereitgestellten Kontext-Token werden genutzt",
  "advisory.underuse_detail":
    "Mit einer größeren Kontextgröße unter Einstellungen › Erweitert › Kontext laufen Chats länger, bevor komprimiert werden muss. Da beim Komprimieren Details verloren gehen, ist ungenutzter Kontext verschenkter Spielraum.",
  "advisory.spec_title": "{model} unterstützt spekulatives Dekodieren – derzeit deaktiviert",
  "advisory.identity_title": "Das angeforderte Modell {model} wird vom Server nicht gemeldet",
  "advisory.identity_detail":
    "Das einzige aktive {source}-Modell ist {observed}. Mokun geht nicht automatisch davon aus, dass diese IDs Aliasse sind. Wähle die gemeldete Modell-ID oder lege einen expliziten Modellverweis an, bevor du dich auf katalogspezifisches Verhalten verlässt.",
  "advisory.degraded_title": "{model} läuft an diesem Endpunkt eingeschränkt",
  "advisory.degraded_detail":
    "{reasons}. Mokun arbeitet trotzdem weiter, allerdings können erzwungene Tool-Aufrufe oder das Denken eingeschränkt sein. Prüfe die Einstellungen für Anbieter und Route oder wähle eine Route, die diese Funktionen unterstützt.",
  "harness.rolled_back": "Änderungen wurden zurückgesetzt ({subject}): {cause}",
  "harness.demoted_block": "Nicht überprüfbare Sperre wurde abgeschwächt ({guard})",
  "error.detail.model_not_in_list":
    "„{model}“ ist nicht in der aktuellen Modellliste von {provider}. Wähle in der Modellauswahl ein anderes Modell und sende erneut.",
  "send.refused.running_elsewhere":
    "Dieser Chat läuft gerade in einem anderen Mokun-Prozess. Warte, bis die Antwort dort fertig ist, und sende dann erneut.",
  "plan.refused.decision": "Wähle „Plan freigeben“ oder „Änderungen anfordern“.",
  "plan.refused.not_plan_mode": "Dieser Chat ist nicht mehr im Planmodus.",
  "plan.refused.generating": "Warte, bis die aktuelle Antwort fertig ist.",
  "plan.refused.no_plan": "Es wartet kein Plan auf Freigabe.",
  "plan.refused.stale": "Ein neuerer Plan hat diesen ersetzt.",
  "plan.refused.feedback_required": "Beschreibe zuerst die gewünschten Änderungen.",
  "plan.refused.not_sent": "Der Plan konnte nicht beantwortet werden. Versuche es erneut.",
  "plan.refused.answered": "Dieser Plan wurde bereits beantwortet.",
  "plan.refused.no_steps": "Behalte mindestens einen Schritt des Plans.",
  "import.error.unreadable": "Die ausgewählten Dateien konnten nicht gelesen werden.",
  "import.error.unrecognized": "Diesen Export kann Mokun nicht lesen.",
  "import.error.download_list":
    "Diese Datei enthält keine Chats, nur die Download-Links von Claude. Öffne die Links darin in dem Browser, in dem du bei Claude angemeldet bist, und wähle dann hier die heruntergeladenen ZIP-Dateien aus. Die Links gelten 24 Stunden.",
  "design.error.project_not_found": "Dieses Design wurde nicht gefunden.",
  "design.error.no_pages": "Dieses Design hat noch keine Seiten.",
  "design.error.invalid_params": "Die Anfrage ist unvollständig.",
  "design.error.unknown_design_system": "Dieses Designsystem existiert nicht mehr.",
  "design.error.unavailable": "Das ist gerade nicht verfügbar.",
  "design.error.choose_code_folder": "Wähle einen Code-Ordner.",
  "design.error.code_folder_missing": "Der gewählte Code-Ordner existiert nicht.",
  "design.error.code_folder_not_a_folder": "Der gewählte Code-Ordner ist kein Ordner.",
  "design.error.code_folder_reserved":
    "In diesem Ordner liegen Mokuns eigene Daten. Wähle einen anderen Code-Ordner.",
  "design.error.render_failed": "Die Vorschau konnte nicht erstellt werden.",
  "design.error.stale":
    "Diese Seite hat sich geändert, seit du sie geöffnet hast. Lade sie neu und versuche es erneut.",
  "design.error.page_not_found": "Diese Seite wurde nicht gefunden.",
  "design.error.presentation_not_opened":
    "Die Präsentation konnte nicht in Design geöffnet werden: {detail}",
  "design.error.page_busy": "Warte, bis der Assistent mit dieser Seite fertig ist.",
  "design.error.nothing_to_undo": "Auf dieser Seite gibt es nichts rückgängig zu machen.",
  "design.error.nothing_to_redo": "Auf dieser Seite gibt es nichts zu wiederholen.",
  "design.error.version_unavailable": "Diese Version ist nicht mehr verfügbar.",
  "design.error.not_a_copy": "Diese Seite ist keine Kopie einer anderen Seite.",
  "design.error.source_gone": "Die Seite, von der diese kopiert wurde, gibt es nicht mehr.",
  "design.error.save_failed": "Die Änderung konnte nicht gespeichert werden.",
  "design.error.duplicate_failed": "Das Design konnte nicht kopiert werden.",
  "design.error.name_required": "Gib einen Namen ein.",
  "design.error.edit_no_text": "Wähle ein Element mit Text, den du ändern möchtest.",
  "design.error.edit_not_styleable": "Dieses Element lässt sich hier nicht gestalten.",
  "design.error.edit_property_refused": "Der Bearbeitungsmodus ändert „{property}“ nicht.",
  "design.error.edit_value_refused":
    "„{value}“ ist kein Wert, den der Bearbeitungsmodus schreiben kann.",
  "design.error.edit_not_a_token": "„{name}“ ist kein Design-Token.",
  "design.error.edit_tweak_unknown": "„{id}“ ist kein Tweak dieser Seite.",
  "design.error.edit_tweak_value": "Der Wert passt nicht zum Tweak „{id}“.",
  "design.error.edit_text_split":
    "Dieser Text wird dynamisch erzeugt oder durch Markup unterbrochen – bitte Mokun, ihn zu ändern.",
  "design.error.edit_text_changed":
    "Dieser Text hat sich geändert, seit du ihn ausgewählt hast – wähle das Element erneut aus.",
  "design.error.edit_text_ambiguous":
    "Dieser Text kommt {count}-mal auf der Seite vor – bitte Mokun, die gewünschte Stelle zu ändern.",
  "design.error.system_folder_required":
    "Lege das Designsystem in einen eigenen Ordner unter artifacts/.",
  "design.error.add_system_failed": "Das Designsystem konnte nicht hinzugefügt werden.",
  "design.error.import_failed": "Das Designsystem konnte nicht importiert werden: {detail}",
  "design.error.import_source_missing": "Das gewählte Objekt existiert nicht mehr.",
  "design.error.import_unsupported":
    "Wähle einen Ordner, ein ZIP-Archiv, eine Markdown-Datei, eine Figma-.fig-Datei oder eine PowerPoint-Vorlage (.pptx, .potx).",
  "design.error.import_too_many_files": "Der Ordner enthält mehr als {count} Dateien.",
  "design.error.folder_too_large": "Der Ordner überschreitet die Größengrenze.",
  "design.error.archive_too_large": "Das Archiv überschreitet die Größengrenze.",
  "design.error.file_too_large": "{file} überschreitet die Größengrenze.",
  "design.error.import_no_system":
    "Kein Designsystem gefunden: Erwartet wird design-system.json, tokens.json, DESIGN.md oder README.md.",
  "design.error.import_empty": "{file} ist leer.",
  "design.error.github_url_invalid":
    "Gib die URL eines GitHub-Repositorys an: https://github.com/<owner>/<repo>[/tree/<branch>/<folder>].",
  "design.error.repo_too_large": "Das Repository überschreitet die Größengrenze.",
  "design.error.fetch_failed": "Das Repository konnte nicht abgerufen werden: {detail}",
  "design.error.url_invalid": "Gib die Webadresse einer Website an: https://example.com/",
  "design.error.url_refused":
    "Diese Adresse lässt sich von hier aus nicht öffnen: Sie gehört nicht zu einer öffentlichen Website.",
  "design.error.capture_failed": "Die Website konnte nicht erfasst werden: {detail}",
  "design.error.compare_host_unconfirmed": "Bestätige, dass Mokun {host} öffnen darf.",
  "design.error.compare_failed": "Die laufende App ließ sich nicht vergleichen: {detail}",
  "design.error.choose_file": "Wähle eine Datei.",
  "design.error.too_many_brief_files": "Eine Nachricht darf höchstens {count} Dateien enthalten.",
  "design.error.attach_failed": "Die Datei konnte nicht angehängt werden: {detail}",
  "design.error.edit_alike_too_many":
    "Diese Seite hat mehr als {count} Elemente dieser Art – bitte Mokun, sie zu ändern.",
  "design.error.edit_target_missing":
    "Dieses Element steht nicht direkt im Quelltext der Seite (es wird per Skript erzeugt oder liegt in einem eingebetteten Bereich) – bitte Mokun, es zu ändern.",
  "design.error.edit_not_an_image": "Wähle ein Bild, das du ändern möchtest.",
  "design.error.edit_image_refused":
    "Diese Datei ist kein Bild, das eine Seite zeigen kann (PNG, JPEG, WebP, GIF oder AVIF).",
  "design.error.deck_not_found":
    "Auf dieser Seite gibt es kein Foliendeck, daher gibt es keine Notizen zu bearbeiten.",
  "design.error.deck_slide_not_found":
    "Diese Folie gibt es auf der Seite nicht mehr – lade das Deck neu und versuche es erneut.",
  "design.error.deck_last_slide": "Eine Präsentation behält mindestens eine Folie.",
  "design.error.edit_reorder_unplaceable":
    "Dieses Element lässt sich nicht neben das gewählte setzen, ohne das Seitenlayout umzubauen – bitte Mokun, es zu verschieben.",
  "design.error.edit_align_unplaceable":
    "Die Auswahl lässt sich hier nicht direkt ausrichten (dafür ist ein Flex- oder Grid-Container mit passender Richtung nötig) – bitte Mokun darum.",
  "design.error.comment_no_anchor": "Der Kommentar ist keinem Element zugeordnet.",
  "design.error.comments_full":
    "Diese Seite hat bereits das Limit von {count} Kommentaren erreicht – erledige oder entferne zuerst einige.",
  "design.error.handoff_failed":
    "Die Dateien für die App konnten nicht geschrieben werden: {detail}",
  "design.error.request_failed": "Die Anfrage konnte nicht vorbereitet werden: {detail}",
  "design.error.send_failed": "Die Anfrage konnte nicht gesendet werden.",
  "design.error.nothing_to_send": "Es gibt keine Kommentare zum Senden.",
  "design.warning.layout_pictures_partial":
    "Nur für {count} von {total} Layouts konnten Vorschaubilder erstellt werden.",
  "design.warning.layout_pictures_failed":
    "Für die Layouts konnten keine Vorschaubilder erstellt werden ({detail}).",
  "design.warning.icons_unsafe": (a) =>
    a.count === 1
      ? "1 kleines SVG-Bild wurde aus dem Icon-Set ausgeschlossen: Die Datei enthält Skripte, externe Verweise, Stile oder Elemente, die sich für Webseiten nicht sicher bereinigen lassen."
      : `${a.count} kleine SVG-Bilder wurden aus dem Icon-Set ausgeschlossen: Die Dateien enthalten Skripte, externe Verweise, Stile oder Elemente, die sich für Webseiten nicht sicher bereinigen lassen.`,
  "design.warning.components_capped":
    "Nur die ersten {count} von {total} angezeigten Folien wurden zu Komponenten.",
  "design.warning.slide_not_converted":
    "Folie {slide} konnte nicht in eine Komponente umgewandelt werden ({detail}).",
  "design.warning.component_pictures_failed":
    "Für die Komponenten {range} konnten keine Vorschaubilder erstellt werden ({detail}).",
  "design.warning.component_pictures_partial":
    "Für {count} von {total} Komponenten konnten keine Vorschaubilder erstellt werden.",
  "design.warning.code_components_capped":
    "Nur die ersten {count} von {total} im Code gefundenen Komponenten wurden übernommen.",
  "design.warning.code_components_described":
    "{count} von {total} Komponenten wurden nur anhand ihres Quellcodes beschrieben und nicht gerendert: {detail}.",
  "design.warning.code_components_dropped":
    "{count} von {total} Komponenten wurden übersprungen: Sie ließen sich weder darstellen noch anhand ihres Markups beschreiben ({detail}).",
  "design.warning.code_components_tailwind_config":
    "Das Tailwind-Theme konnte nicht vollständig gelesen werden (eine Konfiguration, ein Plugin oder ein v3-Stylesheet wurde übersprungen), daher können eigene Farben oder Utilities fehlen.",
  "design.warning.code_components_tailwind_failed":
    "Die Tailwind-Styles konnten nicht kompiliert werden, daher behalten die Komponenten nur ihr eigenes CSS: {detail}.",
  "design.warning.native_components_no_picture":
    "{count} von {total} SwiftUI-Komponenten wurden fürs Web nachgebaut, haben aber kein Referenzbild der echten Komponente: {detail}.",
  "design.warning.vector_pictures":
    "EMF/WMF-Vektorbilder bleiben als Assets erhalten, lassen sich aber nicht in einer HTML-Seite anzeigen.",
  "design.warning.font_embedding_restricted":
    "Das Paket enthält die Schrift {family}, ihre Lizenz erlaubt jedoch keinen Export aus einem Dokument – dafür wurde keine Schriftdatei erzeugt.",
  "design.warning.font_embedding_unsupported":
    "Das Paket enthält die Schrift {family}, doch die Schriftdaten sind komprimiert oder in einem nicht unterstützten Format – dafür wurde keine Schriftdatei erzeugt.",
  "design.warning.figma_no_colors":
    "Die Figma-Datei enthält keine definierten Farbstile oder Variablen; die Farben wurden direkt aus den Ebenen übernommen.",
  "design.warning.figma_fonts_missing":
    "Figma-.fig-Dateien enthalten keine eingebetteten Schriften – füge die Schriftdateien für {families} hinzu, um sie zu laden.",
  "design.warning.icon_sheet_failed":
    "Einige Icons konnten auf den Icon-Übersichten nicht dargestellt werden ({detail})."
};
