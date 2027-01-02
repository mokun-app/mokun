/** The runtime's own questions in German (display catalog). */

import type { AskProseTable } from "./ask-prose-en.js";

export const ASK_PROSE_DE: AskProseTable = {
  "ask.mcp_connect.question":
    "{title} verbinden?\n\nDer Assistent möchte {title} ({subtitle}) nutzen. Beim Verbinden wird {title} zu deinen Connectors hinzugefügt und dein Browser öffnet sich zur Anmeldung bei {vendor}.",
  "ask.mcp_connect.approve": "Verbinden",
  "ask.mcp_connect.deny": "Nicht jetzt",
  "ask.memory_offer.question": "Erinnerungen für deine allgemeinen Chats einschalten?",
  "ask.memory_offer.reason":
    "Mokun merkt sich dann wichtige Fakten und Vorlieben über alle Chats außerhalb eines Projekts hinweg. Das lässt sich jederzeit in den Einstellungen ändern.",
  "ask.memory_offer.approve": "Einschalten",
  "ask.memory_offer.deny": "Nicht jetzt",
  "ask.mcp.from_server": "[MCP-Server: {server}] {message}",
  "ask.mcp.needs_decision":
    "Dieser MCP-Server braucht eine Entscheidung, bevor er weitermachen kann.",
  "ask.mcp.required": "{title} (erforderlich)",
  "ask.mcp.continue": "Weiter",
  "ask.mcp.decline": "Ablehnen",
  "ask.mcp.yes": "Ja",
  "ask.mcp.no": "Nein",
  "ask.mcp.number": "Zahl",
  "ask.permission.write_outside":
    "`{tool}` möchte außerhalb des Projektordners schreiben (`{path}`). Dafür ist deine Freigabe nötig.",
  "ask.permission.read_outside":
    "`{tool}` möchte außerhalb des Projektordners lesen ({paths}). Dafür ist deine Freigabe nötig.",
  "ask.permission.read_credential":
    "`{tool}` möchte eine Datei mit Zugangsdaten lesen ({paths}). Der Inhalt würde zum Modell gelangen. Dafür ist deine Freigabe nötig.",
  "ask.permission.egress_signed_in":
    "`{tool}` möchte {url} im angemeldeten Browser öffnen. Dafür ist deine Freigabe nötig.",
  "ask.permission.egress_probe":
    "`{tool}` möchte direkt über Mokun (außerhalb der Sandbox) auf {url} zugreifen. Dafür ist deine Freigabe nötig.",
  "ask.permission.refused_host":
    "{hosts} war in diesem Chat für einen Befehl nicht erlaubt. `{tool}` möchte die Adresse jetzt öffnen.",
  "ask.permission.debug_outside_sandbox":
    "`{program}` im Debugger außerhalb der Sandbox starten? Das Programm und jeder darin ausgewertete Ausdruck laufen mit deinem vollen Zugriff auf diesen Rechner.",
  "ask.permission.unsandboxed_code":
    "`{tool}` möchte Code auf deinem Rechner ausführen. Hier ist keine Betriebssystem-Sandbox aktiv, der Code läuft also uneingeschränkt. Dafür ist deine Freigabe nötig.",
  "ask.permission.save_project_document":
    "`{tool}` möchte „{name}“ ({file}) als Projektdokument speichern. Es bleibt unter „Im Kontext“ verfügbar, sodass jeder Chat dieses Projekts es findet und öffnen kann. Danach kann Mokun es nur noch lesen, nicht mehr ändern. Dafür ist deine Freigabe nötig.",
  "ask.permission.git_control_changed":
    "`{tool}` möchte Git ausführen, doch die Git-Steuerdateien des Repositorys haben sich seit deiner letzten Freigabe geändert ({changes}). Hooks, Filter und Konfigurationsbefehle können Programme auf deinem Rechner ausführen. Dafür ist deine Freigabe nötig.",
  "ask.permission.publish_git_push":
    "`{tool}` möchte den Branch {branch} nach {remote} pushen. Dabei werden Änderungen über deinen Computer hinaus veröffentlicht – dafür ist deine Freigabe nötig.",
  "ask.permission.publish_git_push_commits":
    "`{tool}` möchte den Branch {branch} nach {remote} pushen. Gesendete Commits: {commits}. Dabei werden Änderungen über deinen Computer hinaus veröffentlicht – dafür ist deine Freigabe nötig.",
  "ask.permission.publish_git_pr":
    "`{tool}` möchte den Pull Request „{title}“ beim Hosting-Dienst öffnen. Dabei werden Inhalte über deinen Computer hinaus veröffentlicht – dafür ist deine Freigabe nötig.",
  "ask.permission.publish_mcp_write":
    "Der Connector gibt nicht an, was dieses Tool bewirkt – es kann etwas senden, posten oder ändern. Dafür ist deine Freigabe nötig.",
  "ask.permission.publish_mcp_open_world":
    "Laut Connector greift dieses Tool über deinen Rechner hinaus – es kann extern etwas senden, posten oder ändern. Dafür ist deine Freigabe nötig.",
  "ask.permission.publish_mcp_destructive":
    "Laut Connector kann dieses Tool Daten löschen oder überschreiben. Dafür ist deine Freigabe nötig.",
  "ask.permission.consent_config_write":
    "`{tool}` möchte `{path}` ändern – diese Datei legt Befehle fest, die Mokun mit deiner vollen Umgebung ausführt. Mit deiner Freigabe wird die Datei geschrieben; ihre Hooks bleiben deaktiviert, bis du sie in Mokun auf der Seite „Hooks“ freigibst.",
  "ask.permission.browser_control_grant":
    "„Immer“ erlaubt dem Agenten auf dieser Seite auch Klicks, Eingaben und Skripte auf {host}.",
  "ask.permission.browser_chat_grant": "„Erlauben“ gilt für {hosts} im ganzen Chat.",
  "ask.permission.private_network":
    "auf ein Gerät in deinem lokalen Netzwerk zugreifen ({hosts}): {detail}",
  "ask.permission.leave_sandbox": "OS-Sandbox verlassen: {detail}",
  "ask.permission.shell_file_access":
    "Dateizugriff per Shell – üblicherweise übernehmen das workspace_read / workspace_search: {detail}",
  "ask.permission.untrusted_destination":
    "Mokun fragt, weil du diese Adresse nicht genannt hast und sie in keinem bisherigen Ergebnis vorkam. Ein Ja gilt in diesem Chat für die ganze Website: {detail}",
  "ask.permission.untrusted_data_flow":
    "Mokun fragt, weil der Befehl Text aus Webseiten oder Tool-Ergebnissen übernimmt.",
  "ask.permission.untrusted_shell_host":
    "Mokun fragt, weil der Befehl auf {host} zugreift. Du hast diese Adresse nicht genannt; sie kam nur in Webseiten oder Tool-Ergebnissen vor.",
  "ask.permission.untrusted_shell_download_run":
    "Mokun fragt, weil der Befehl eine Datei startet, die aus Web- oder Tool-Ergebnissen heruntergeladen wurde.",
  "ask.permission.untrusted_shell_install":
    "Mokun fragt, weil der Befehl Pakete installiert, die möglicherweise aus Webseiten oder Tool-Ergebnissen in diesem Chat stammen.",
  "ask.permission.untrusted_host_grant":
    "Mit deiner Freigabe dürfen auch spätere Befehle in diesem Chat auf denselben Host zugreifen. Bei heruntergeladenen Dateien, Paketinstallationen und dauerhaft wirksamen Dateien wird weiterhin nachgefragt.",
  "ask.permission.untrusted_reuse_grant":
    "Mit deiner Freigabe dürfen in diesem Chat auch weitere Inhalte aus {source} in diese Datei übernommen werden.",
  "ask.permission.untrusted_shell_reuse_grant":
    "Mit deiner Freigabe dürfen auch spätere Befehle in diesem Chat denselben Inhalt in der Sandbox wiederverwenden – solange sie kein Netzwerk-Tool starten, keine heruntergeladene Datei ausführen und keine Anweisungs- oder dauerhaft wirksame Datei berühren.",
  "ask.permission.untrusted_upload":
    "Dateien trotz nicht vertrauenswürdiger Inhalte senden – in diesem Chat gibt es Web- oder Tool-Ergebnisse, und die Seite könnte Daten abgreifen: {detail}",
  "ask.permission.untrusted_standing_instruction":
    "speichern – der Text stammt aus {source} und würde künftige Chats steuern: {detail}",
  "ask.permission.untrusted_write_instruction":
    "`{path}` schreiben – der Text enthält Befehle und stammt aus {source}.",
  "ask.permission.untrusted_write_ci":
    "`{path}` schreiben – die Datei wird bei jedem Push automatisch ausgeführt, und der Text stammt aus {source}.",
  "ask.permission.untrusted_write_hook":
    "`{path}` schreiben – die Datei wird bei Git-Aktionen wie Commit oder Push automatisch ausgeführt, und der Text stammt aus {source}.",
  "ask.permission.untrusted_write_manifest":
    "`{path}` schreiben – Skripte in dieser Datei laufen bei der Installation automatisch, und der Text stammt aus {source}.",
  "ask.permission.untrusted_write_host":
    "`{path}` schreiben – der Text stammt aus {source} und verweist auf {host}, eine Adresse, die du nicht genannt hast.",
  "ask.permission.untrusted_write_publish":
    "veröffentlichen – der Text stammt aus {source}: {detail}",
  "ask.permission.project_instructions": "Dauerhafte Anweisungen dieses Projekts ändern: {detail}",
  "ask.permission.project_instructions_replaces":
    "Dauerhafte Anweisungen dieses Projekts ändern (ersetzt {count} Zeichen): {detail}",
  "ask.permission.subjects_one": "{tool}: {path}",
  "ask.permission.subjects_many": "{tool} ({count}):\n{paths}",
  "ask.permission.subjects_more": "und {count} weitere",
  "ask.permission.subjects_recursive":
    "{detail}\nOrdner werden mitsamt ihrem gesamten Inhalt gelöscht.",
  "ask.permission.git_commit_series": "{count} Commits in dieser Reihenfolge:",
  "ask.permission.git_commit_paths": "„{message}“ committen:\n{paths}",
  "ask.permission.git_commit_all": "alle Änderungen committen: „{message}“",
  "ask.permission.git_commit_staged": "die vorgemerkten Änderungen committen: „{message}“",
  "ask.permission.git_push_branch": "{branch} nach {remote} pushen",
  "ask.permission.git_push_current": "den aktuellen Branch nach {remote} pushen",
  "ask.permission.git_pr_create": "einen Pull Request öffnen: „{title}“",
  "ask.permission.move": "{from} nach {to} verschieben",
  "ask.permission.stdin_label": "Shell-Aufgabe {action} · {task} · {effects}",
  "ask.permission.appends_newline": "hängt Zeilenumbruch an",
  "ask.permission.no_newline": "ohne Zeilenumbruch",
  "ask.permission.closes_stdin": "{effect}, schließt stdin",
  "ask.permission.stdin_input": "{label}: {input}",
  "ask.permission.stdin_no_input": "{label}: keine Eingabe",
  "ask.browser.unknown_action": "Unbekannte Browser-Aktion „{action}“",
  "ask.browser.no_action": "Browser-Aktion ohne Aktionsnamen",
  "ask.browser.open": "{url} öffnen",
  "ask.browser.open_no_url": "Seite öffnen (keine URL angegeben – der Aufruf schlägt fehl)",
  "ask.browser.open_new_tab": "{url} in einem neuen Tab öffnen",
  "ask.browser.new_empty_tab": "Neuen leeren Tab öffnen",
  "ask.browser.click": "{target} anklicken",
  "ask.browser.click_no_target": "Klicken (kein verwendbares Ziel – der Aufruf schlägt fehl)",
  "ask.browser.click_right": "{target} mit der rechten Maustaste anklicken",
  "ask.browser.click_middle": "{target} mit der mittleren Maustaste anklicken",
  "ask.browser.click_double": "{target} doppelklicken",
  "ask.browser.click_triple": "{target} dreifach anklicken",
  "ask.browser.click_times": "{action} ({count}-mal)",
  "ask.browser.click_holding": "{action}, dabei {keys} gedrückt halten",
  "ask.browser.hover": "Mauszeiger über {target} bewegen",
  "ask.browser.hover_no_target":
    "Mauszeiger bewegen (kein verwendbares Ziel – der Aufruf schlägt fehl)",
  "ask.browser.drag": "{from} auf {to} ziehen",
  "ask.browser.drag_no_target": "Ziehen (Start und Ziel fehlen – der Aufruf schlägt fehl)",
  "ask.browser.set_value": "{target} auf „{text}“ setzen",
  "ask.browser.set_on": "{target} einschalten",
  "ask.browser.set_off": "{target} ausschalten",
  "ask.browser.select_options": "{options} in {target} auswählen",
  "ask.browser.set_value_none":
    "Feldwert setzen (kein verwendbares Feld oder kein Wert – der Aufruf schlägt fehl)",
  "ask.browser.find": "Elemente auf der Seite suchen",
  "ask.browser.viewport": "Darstellungsgröße der Seite ändern: {details}",
  "ask.browser.viewport_none":
    "Darstellungsgröße der Seite ändern (keine Werte angegeben – der Aufruf schlägt fehl)",
  "ask.browser.batch": "{count} Browser-Schritte der Reihe nach ausführen:\n{steps}",
  "ask.browser.batch_step": "{n}. {action}",
  "ask.browser.batch_none":
    "Browser-Schritte ausführen (keine Schritte angegeben – der Aufruf schlägt fehl)",
  "ask.browser.type_no_text": "Tippen (kein Text angegeben – der Aufruf schlägt fehl)",
  "ask.browser.type_into": "„{text}“ in {target} eingeben",
  "ask.browser.focused_field": "das fokussierte Feld",
  "ask.browser.unusable_target": "ein ungültiges Ziel (der Aufruf schlägt fehl)",
  "ask.browser.replacing": "{action} (ersetzt den bisherigen Inhalt)",
  "ask.browser.then_enter": "{action}, dann Enter drücken",
  "ask.browser.press": "{key} drücken",
  "ask.browser.press_no_key": "Taste drücken (keine Taste angegeben – der Aufruf schlägt fehl)",
  "ask.browser.scroll_to": "{target} in den sichtbaren Bereich scrollen",
  "ask.browser.scroll_screen": "Eine Bildschirmseite nach unten scrollen",
  "ask.browser.scroll_up": "{px} px nach oben scrollen",
  "ask.browser.scroll_down": "{px} px nach unten scrollen",
  "ask.browser.scroll_up_at": "{px} px nach oben scrollen (Position: {target})",
  "ask.browser.scroll_down_at": "{px} px nach unten scrollen (Position: {target})",
  "ask.browser.switch_tab": "Zu Tab {tab} wechseln",
  "ask.browser.close_tab": "Tab {tab} schließen",
  "ask.browser.switch_tab_none": "Tab wechseln (kein Tab angegeben)",
  "ask.browser.close_tab_none": "Tab schließen (kein Tab angegeben)",
  "ask.browser.switch_tab_missing": "Zu Tab „{ref}“ wechseln (diesen Tab gibt es nicht)",
  "ask.browser.close_tab_missing": "Tab „{ref}“ schließen (diesen Tab gibt es nicht)",
  "ask.browser.tab_titled": "„{title}“ ({location})",
  "ask.browser.tab_untitled": "ohne Titel ({location})",
  "ask.browser.back": "Zurück",
  "ask.browser.forward": "Vorwärts",
  "ask.browser.reload": "Seite neu laden",
  "ask.browser.close": "Browser schließen",
  "ask.browser.wait_for": "Auf „{text}“ warten",
  "ask.browser.wait_page": "Auf die Seite warten",
  "ask.browser.read_page": "Seite lesen",
  "ask.browser.record_start": "Aufzeichnung des Ablaufs „{workflow}“ starten",
  "ask.browser.record_start_no_name":
    "Aufzeichnung eines Ablaufs starten (kein Name angegeben – der Aufruf schlägt fehl)",
  "ask.browser.record_stop": "Aufgezeichneten Ablauf speichern",
  "ask.browser.run_workflow": "Ablauf „{workflow}“ ausführen",
  "ask.browser.run_workflow_no_name":
    "Einen Ablauf ausführen (kein Name angegeben – der Aufruf schlägt fehl)",
  "ask.browser.run_workflow_steps":
    "Ablauf „{workflow}“ ausführen ({count} Schritte der Reihe nach):\n{steps}",
  "ask.browser.list_workflows": "Gespeicherte Abläufe auflisten",
  "ask.browser.screenshot": "Bildschirmfoto aufnehmen",
  "ask.browser.console": "Konsole der Seite lesen",
  "ask.browser.network": "Netzwerkanfragen der Seite lesen",
  "ask.browser.evaluate": "Seitencode ausführen: {code}",
  "ask.browser.evaluate_no_code":
    "Seitencode ausführen (kein Ausdruck angegeben – der Aufruf schlägt fehl)",
  "ask.browser.tabs": "Offene Tabs auflisten",
  "ask.browser.dialog_accept": "Dialog der Seite bestätigen: „{message}“",
  "ask.browser.dialog_accept_text":
    "Dialog der Seite „{message}“ bestätigen und mit „{text}“ antworten",
  "ask.browser.dialog_dismiss": "Dialog der Seite ablehnen: „{message}“",
  "ask.browser.dialog_none":
    "Dialog der Seite beantworten (kein Dialog offen – der Aufruf schlägt fehl)",
  "ask.browser.dialog_no_answer":
    "Dialog der Seite beantworten (keine Antwort angegeben – der Aufruf schlägt fehl)",
  "ask.browser.upload": "{files} auf die Seite hochladen",
  "ask.browser.upload_into": "{files} in {target} hochladen",
  "ask.browser.upload_no_files":
    "Dateien hochladen (keine Dateien angegeben – der Aufruf schlägt fehl)",
  "ask.browser.downloads": "Heruntergeladene Dateien auflisten",
  "ask.browser.pdf": "Seite als PDF speichern",
  "ask.browser.on_page": "{action}\nauf {location}",
  "ask.browser.no_page": "{action}\n(noch keine Seite geöffnet)",
  "ask.target.element": "das Element „{selector}“",
  "ask.target.role_named": "{role} „{name}“",
  "ask.target.role": "das {role}-Element",
  "ask.target.text": "den Text „{text}“",
  "ask.target.point": "den Punkt ({x}, {y})",
  "ask.target.nth": "{target} (Treffer {n})",
  "ask.safety.secret_write": "Vorsicht: Dieser Befehl {reason}.",
  "ask.safety.secret_write_inside": "Vorsicht: Dieser Befehl {reason} (innerhalb des Projekts).",
  "ask.safety.secret_write_outside":
    "Vorsicht: Dieser Befehl {reason} (AUSSERHALB des Projektordners).",
  "ask.safety.secret_exposure":
    "Vorsicht: Dieser Befehl {reason}. Der Wert würde in den Kontext des Modells gelangen.",
  "ask.safety.secret_exposure_inside":
    "Vorsicht: Dieser Befehl {reason} (innerhalb des Projekts). Der Wert würde in den Kontext des Modells gelangen.",
  "ask.safety.secret_exposure_outside":
    "Vorsicht: Dieser Befehl {reason} (AUSSERHALB des Projektordners). Der Wert würde in den Kontext des Modells gelangen.",
  "ask.safety.destructive": "DESTRUKTIV: {reason} – lässt sich nicht rückgängig machen.",
  "ask.safety.destructive_inside":
    "DESTRUKTIV: {reason} innerhalb des Projekts – lässt sich nicht rückgängig machen.",
  "ask.safety.destructive_outside":
    "DESTRUKTIV: {reason} AUSSERHALB des Projektordners – lässt sich nicht rückgängig machen.",
  "ask.safety_reason.rm_recursive_or_forced": "Rekursives oder erzwungenes Löschen",
  "ask.safety_reason.rm_recursive_forced": "Rekursives, erzwungenes Löschen",
  "ask.safety_reason.raw_disk_write": "Direktes Schreiben auf einen Datenträger",
  "ask.safety_reason.filesystem_format": "Formatieren eines Dateisystems",
  "ask.safety_reason.unrecoverable_overwrite": "Unwiederbringliches Überschreiben",
  "ask.safety_reason.file_truncation": "Kürzen einer Datei",
  "ask.safety_reason.recursive_permission_change": "Rekursive Änderung von Berechtigungen",
  "ask.safety_reason.discards_uncommitted": "Verwerfen nicht committeter Arbeit",
  "ask.safety_reason.deletes_untracked": "Löschen nicht versionierter Dateien",
  "ask.safety_reason.force_push": "Force-Push (überschreibt die Remote-Historie)",
  "ask.safety_reason.raw_device_write": "Direktes Schreiben auf ein Gerät",
  "ask.safety_reason.no_preserve_root": "Deaktivieren des Schutzes für das Wurzelverzeichnis",
  "ask.safety_reason.find_delete": "Entfernen von Dateien mit find -delete",
  "ask.safety_reason.docker_volume_rm": "Entfernen von Docker-Volumes (Datenverlust)",
  "ask.safety_reason.docker_system_prune": "Bereinigen von Docker-Systemressourcen",
  "ask.safety_reason.docker_container_remove":
    "Erzwungenes Entfernen oder Beenden von Docker-Containern",
  "ask.safety_reason.docker_compose_down_volumes": "compose down mit Entfernen der Volumes",
  "ask.safety_reason.kubectl_delete": "Löschen von Kubernetes-Ressourcen",
  "ask.safety_reason.sql_drop_table": "Entfernen von Tabellendaten (DROP TABLE)",
  "ask.safety_reason.sql_truncate_table": "Leeren von Tabellendaten (TRUNCATE TABLE)",
  "ask.safety_reason.sql_drop_database": "Löschen einer ganzen Datenbank (DROP DATABASE / SCHEMA)",
  "ask.safety_reason.helm_uninstall": "Deinstallieren eines Helm-Releases",
  "ask.safety_reason.redis_flush": "Löschen von Redis-Daten (FLUSHALL / FLUSHDB)",
  "ask.safety_reason.pipe_to_shell": "Ausführen heruntergeladener Inhalte direkt in einer Shell",
  "ask.safety_reason.shell_substitution":
    "Ausführen heruntergeladener Inhalte per Shell-Substitution",
  "ask.safety_reason.process_substitution":
    "Ausführen heruntergeladener Inhalte per Prozess-Substitution",
  "ask.safety_reason.secret_into_file":
    "schreibt offenbar einen API-Schlüssel oder ein Token in eine Datei",
  "ask.safety_reason.dumps_env": "gibt Umgebungsvariablen aus",
  "ask.safety_reason.prints_credential_var": "gibt eine Umgebungsvariable mit Zugangsdaten aus",
  "ask.safety_reason.reads_credentials_file": "liest eine Datei mit Zugangsdaten",
  "ask.safety_reason.reads_key_file": "liest eine Schlüssel- oder Zertifikatsdatei",
  "ask.safety_reason.prints_access_token": "gibt ein Zugriffstoken aus",
  "ask.safety_reason.reads_keychain": "liest Zugangsdaten aus dem macOS-Schlüsselbund",
  "ask.safety_reason.reads_defaults": "liest Zugangsdaten aus macOS-Einstellungsdateien (plist)",
  "ask.safety_reason.osascript":
    "nutzt osascript, das auf Schlüsselbund, Dialoge und Netzwerk zugreifen kann",
  "ask.safety_reason.xattr_keychain": "liest erweiterte Attribute aus Schlüsselbund-Bereichen",
  "ask.safety_reason.dscl": "liest Zugangsdaten des Verzeichnisdienstes",
  "ask.safety_reason.csrutil": "fragt die Konfiguration des Systemintegritätsschutzes ab",
  "ask.layout.paragraphs": "{first}\n\n{rest}",
  "ask.layout.lines": "{first}\n{rest}",
  "ask.layout.list": "{first}, {rest}",
  "ask.layout.code_block": "```\n{body}\n```",
  "ask.skill_hook.intro":
    "Der Skill „{skill}“ definiert Hooks – also Shell-Befehle, die Mokun auf diesem Computer ausführen würde, solange der Skill aktiv ist. {containment}",
  "ask.skill_hook.containment.sandboxed":
    "Sie laufen in derselben Sandbox wie die Shell-Befehle des Agenten: Sie dürfen nur dort schreiben, wo auch diese schreiben dürfen (im Projekt, in Temp- und Toolchain-Caches sowie im Statusordner des Skills), niemals in Mokuns Kopie des Pakets, und erhalten denselben Netzwerkzugang und dieselbe Umgebung.",
  "ask.skill_hook.containment.sandboxed_session_policy":
    "Sie laufen in derselben Sandbox wie die Shell-Befehle des Agenten. Unter Windows wendet diese Sandbox (srt-win) jedoch nur ihre Sitzungsrichtlinie an – ohne Schreibgrenzen pro Befehl und ohne Mokuns eigene Dateien pro Befehl zu verbergen.",
  "ask.skill_hook.containment.sandbox_off":
    "Die Shell-Sandbox ist in Mokuns Einstellungen deaktiviert. Daher laufen sie wie die Shell-Befehle des Agenten: ohne Sandbox, mit deinen Benutzerrechten.",
  "ask.skill_hook.containment.no_sandbox_helper":
    "Auf diesem Computer ist keine OS-Sandbox verfügbar. Daher laufen sie wie die Shell-Befehle des Agenten: ohne Sandbox, mit deinen Benutzerrechten.",
  "ask.skill_hook.containment.sandbox_required_unavailable":
    "Die Shell-Sandbox ist vorgeschrieben, auf diesem Computer aber nicht verfügbar. Daher werden weder diese Hooks noch die Shell-Befehle des Agenten ausgeführt.",
  "ask.skill_hook.package": "Skill-Paket: {dir}",
  "ask.skill_hook.would_run":
    "Auszuführende Befehle (wie definiert, mit dem Projektordner als Arbeitsverzeichnis):",
  "ask.skill_hook.hook": "Hook {n} – {trigger}:",
  "ask.skill_hook.trigger_matcher": "{event} mit Matcher {matcher}",
  "ask.skill_hook.trigger_tools": "{event} mit Matcher {matcher} → {tools}",
  "ask.hook.confirm": "Ein Hook dieses Projekts möchte, dass du entscheidest.",
  "ask.skill_hook.every_tool": "jedes Tool",
  "ask.skill_hook.mcp_prefix": "Tools des MCP-Servers {server}, die mit {prefix} beginnen",
  "ask.skill_hook.mcp_server": "jedes Tool des MCP-Servers {server}",
  "ask.skill_hook.placeholders":
    "Mokun ersetzt die Pfad-Platzhalter `$CLAUDE_SKILL_DIR` / `$CLAUDE_PLUGIN_ROOT` (Mokuns eigene Kopie dieses Pakets, angelegt bei deiner Freigabe), `$CLAUDE_PROJECT_DIR` (dieses Projekt) und `$CLAUDE_PLUGIN_DATA` (Statusordner des Skills) durch diese Pfade; `$MOKUN_SKILL_ROOT` zeigt auf die Kopie.",
  "ask.skill_hook.placeholders_shown":
    "Mokun ersetzt diese Pfad-Platzhalter in den Befehlen durch die angezeigten Pfade (für die Shell in Anführungszeichen); `$MOKUN_SKILL_ROOT` zeigt auf die Kopie:",
  "ask.skill_hook.placeholder_skill_dir":
    "- `$CLAUDE_SKILL_DIR`, `$CLAUDE_PLUGIN_ROOT` → Mokuns private Kopie dieses Pakets, angelegt bei deiner Freigabe: {path}",
  "ask.skill_hook.placeholder_project": "- `$CLAUDE_PROJECT_DIR` → dieses Projekt: {path}",
  "ask.skill_hook.placeholder_data":
    "- `$CLAUDE_PLUGIN_DATA` → der Statusordner des Skills: {path}",
  "ask.skill_hook.never_header":
    "Nicht unterstützt (wird nie ausgeführt, gekürzt angezeigt):\n{block}",
  "ask.skill_hook.never_more": "… und {n} weitere, die nie ausgeführt werden",
  "ask.skill_hook.approving":
    "Die Freigabe gilt für genau dieses Paket – nicht für das, worauf seine Befehle außerhalb davon zugreifen. Ein Befehl im Projekt kann Code ausführen, den der Agent verändern darf: Git-Hooks und Git-Konfiguration (`core.hooksPath`, `core.fsmonitor`), `make`, `npx`, Test-Runner, Linter und deren Konfigurationsdateien, beliebige Projektdateien oder den Statusordner des Skills. In der Sandbox kann dieser Code nicht mehr als die Shell-Befehle des Agenten; ohne Sandbox läuft er mit deinen Benutzerrechten. Erlaube dies nur, wenn du diesem Skill und seinen Befehlen vertraust.",
  "ask.skill_hook.ask_again":
    "Bei jeder Änderung am Paket fragt Mokun erneut nach. Wenn du ablehnst, bleiben die Hooks deaktiviert, und Mokun fragt nach einem Neustart erneut.",
  "ask.skill_hook.approve": "Diese Hooks erlauben",
  "ask.skill_hook.deny": "Nicht ausführen",
  "ask.card.title_blocked": "Diese Aktion ist blockiert",
  "ask.card.title_outside_write": "Schreiben außerhalb des Projekts",
  "ask.card.title_outside_read": "Lesen außerhalb des Projekts",
  "ask.card.title_approval": "Freigabe nötig",
  "ask.card.title_batch": "{count} Änderungen anwenden?",
  "ask.card.mode_why": "Freigabemodus: Vor Änderungen fragen",
  "ask.card.refused_before": "Einen ähnlichen Befehl hast du abgelehnt",
  "ask.card.publishes": "Veröffentlicht außerhalb dieses Computers, in deinem Namen",
  "ask.card.asks_each_time":
    "Fragt jedes Mal nach: Diese Zeile schreibt eine Datei oder führt einen Befehl in einem anderen aus",
  "ask.card.title_browser": "Diese Browser-Aktion erlauben?",
  "ask.card.title_stdin": "Eingabe für Shell-Aufgabe freigeben?",
  "ask.card.title_command": "Diesen Befehl ausführen?",
  "ask.card.title_command_outside": "Diesen Befehl außerhalb der Sandbox ausführen?",
  "ask.card.title_dry_run": "Simulation: {tool} wirklich ausführen?",
  "ask.card.dry_run_explain":
    "Dieses Tool gehört zu einer verbundenen App – Mokun kann nicht erkennen, was es verändert.",
  "ask.card.sub_agent": "Sub-Agent {name} · {detail}",
  "ask.card.sub_agent_only": "Sub-Agent {name}",
  "ask.card.shell_stdin": "Shell-Aufgabe · stdin",
  "ask.card.browser": "Browser",
  "ask.card.always": "Immer erlauben",
  "ask.card.always_named": "{what} immer erlauben",
  "ask.card.always_scoped": "{scope}: {what}",
  "ask.card.scope_project": "In diesem Projekt",
  "ask.card.scope_everywhere": "In allen Projekten",
  "ask.card.scope_general_chats": "In allgemeinen Chats",
  "ask.card.scope_opens": "{scope}, öffnet {label}",
  "ask.card.scope_opens_here": "{scope}, öffnet {label} nur hier",
  "ask.card.group_prefix_more": "{first} und {count} weitere",
  "ask.card.always_path": "Alles in {folder}",
  "ask.card.always_chat": "Nur in diesem Chat: {label}",
  "ask.card.always_chat_exact": "Genau dieser Befehl, für diesen Chat",
  "ask.card.help_chat_exact":
    "Genau diesen Befehl nur für diesen Chat erlauben. Nichts wird gespeichert; es endet mit dem Chat.",
  "ask.card.always_on": "Immer auf {label}",
  "ask.card.always_widening": "Immer in diesem Projekt: {label}",
  "ask.card.always_widening_general": "Immer in allgemeinen Chats: {label}",
  "ask.card.always_downloads": "In diesem Projekt immer laden",
  "ask.card.always_downloads_general": "In allgemeinen Chats immer laden",
  "ask.card.always_prefix": "Befehle, die mit {first} beginnen",
  "ask.card.always_prefix_more": "Befehle, die mit {first} beginnen, und {count} weitere",
  "ask.card.always_program": "Alle Befehle mit {programs}",
  "ask.card.always_mcp_tool": "Dieses Tool: {tool}",
  "ask.card.always_mode": "Änderungen in diesem Chat erlauben",
  "ask.card.help_path": "Schreibzugriffe in {folder} immer erlauben",
  "ask.card.help_path_read": "Lesezugriffe in {folder} immer erlauben",
  "ask.card.help_chat":
    "{label} nur in diesem Chat erlauben. Die Freigabe wird nicht gespeichert und endet mit diesem Chat.",
  "ask.card.help_on": "Auf {label} immer erlauben",
  "ask.card.help_widening":
    "Weitere Befehle erreichen {label} ohne Nachfrage, auch in späteren Chats. Lässt sich unter Einstellungen › Shell & Sicherheit wieder entfernen.",
  "ask.card.widening_why": "Öffnet nur {what}; die Sandbox bleibt aktiv",
  "ask.card.help_browser":
    "Solche Browser-Aktionen auf {label} immer erlauben. Lässt sich unter Einstellungen › Shell & Sicherheit wieder entfernen.",
  "ask.card.help_browser_control":
    "Klicks, Eingaben und Skripte auf {label} immer erlauben. Lässt sich unter Einstellungen › Shell & Sicherheit wieder entfernen.",
  "ask.card.help_prefix": "Immer erlauben: {commands}",
  "ask.card.help_program":
    "Mokun fragt bei Befehlen mit {programs} nicht mehr nach. Bei zerstörenden Befehlen und Zugriffen auf Zugangsdaten fragt Mokun weiterhin nach.",
  "ask.card.help_mcp_tool": "Dieses MCP-Tool immer erlauben",
  "ask.card.help_mode": "Schaltet diesen Chat auf „Änderungen annehmen“ um",
  "ask.field.yes": "Ja",
  "ask.field.no": "Nein",
  "ask.field.hidden": "Verborgen",
  "ask.field.item": "{label} {n}",
  "ask.field.more": (a) => (a.count === 1 ? "1 weiteres Feld" : `${a.count} weitere Felder`)
};
