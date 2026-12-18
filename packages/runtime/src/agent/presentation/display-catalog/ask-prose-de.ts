/** The runtime's own questions in German (display catalog). */

import type { AskProseTable } from "./ask-prose-en.js";

export const ASK_PROSE_DE: AskProseTable = {
  "ask.mcp_connect.question":
    "{title} verbinden?\n\nDer Assistent möchte {title} ({subtitle}) verwenden. Beim Verbinden wird {title} zu deinen Connectors hinzugefügt, und dein Browser öffnet sich zur Anmeldung bei {vendor}.",
  "ask.mcp_connect.approve": "Verbinden",
  "ask.mcp_connect.deny": "Nicht jetzt",
  "ask.memory_offer.question": "Erinnerungen für deine allgemeinen Chats einschalten?",
  "ask.memory_offer.reason":
    "Mokun kann sich dann dauerhafte Fakten und Vorlieben über Chats außerhalb eines Projekts hinweg merken. Du kannst das in den Einstellungen ändern.",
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
    "`{tool}` möchte {url} mit deinem angemeldeten Browser-Zustand öffnen. Dafür ist deine Freigabe nötig.",
  "ask.permission.egress_probe":
    "`{tool}` möchte {url} von Mokun selbst aus erreichen, außerhalb der Sandbox. Dafür ist deine Freigabe nötig.",
  "ask.permission.unsandboxed_code":
    "`{tool}` möchte Code auf deinem Rechner ausführen, aber hier ist keine Betriebssystem-Sandbox aktiv, nichts schränkt ihn ein. Dafür ist deine Freigabe nötig.",
  "ask.permission.save_project_document":
    "`{tool}` möchte „{name}“ ({file}) als Projektdokument speichern. Es wird „Im Kontext“ gehalten, sodass jeder Chat dieses Projekts es findet und öffnen kann, und Mokun kann es danach nur noch lesen, nicht mehr ändern. Dafür ist deine Freigabe nötig.",
  "ask.permission.git_control_changed":
    "`{tool}` möchte git ausführen, aber die Git-Steuerdateien des Repositorys haben sich seit deiner letzten Freigabe geändert ({changes}). Hooks, Filter und Befehle in der Konfiguration führen Programme auf deinem Rechner aus. Dafür ist deine Freigabe nötig.",
  "ask.permission.publish_git_push":
    "`{tool}` möchte den Branch {branch} nach {remote} pushen. Das veröffentlicht außerhalb dieses Computers und braucht deine Freigabe.",
  "ask.permission.publish_git_pr":
    "`{tool}` möchte beim Hosting-Dienst einen Pull Request „{title}“ öffnen. Das veröffentlicht außerhalb dieses Computers und braucht deine Freigabe.",
  "ask.permission.publish_mcp_write":
    "Der Connector sagt nicht, was dieses Tool bewirkt: Es kann etwas senden, posten oder ändern. Dafür ist deine Freigabe nötig.",
  "ask.permission.publish_mcp_open_world":
    "Laut Connector wirkt dieses Tool über deinen Rechner hinaus: Es kann dort etwas senden, posten oder ändern. Dafür ist deine Freigabe nötig.",
  "ask.permission.publish_mcp_destructive":
    "Laut Connector kann dieses Tool Daten löschen oder überschreiben. Dafür ist jedes Mal deine Freigabe nötig.",
  "ask.permission.consent_config_write":
    "`{tool}` möchte `{path}` ändern – diese Datei legt Befehle fest, die Mokun mit deiner vollen Umgebung ausführt. Mit der Freigabe wird die Datei geschrieben; ihre Hooks bleiben aus, bis du sie in den Projekt-Hooks-Einstellungen von Mokun freigibst.",
  "ask.permission.browser_control_grant":
    "„Immer“ erlaubt dem Agent auf dieser Seite auch Klicks, Eingaben und Skripte auf {host}.",
  "ask.permission.browser_chat_grant": "„Erlauben“ gilt für {hosts} im ganzen Chat.",
  "ask.permission.private_network":
    "auf ein Gerät in deinem lokalen Netzwerk zugreifen ({hosts}): {detail}",
  "ask.permission.leave_sandbox": "OS-Sandbox verlassen: {detail}",
  "ask.permission.sandbox_widening_grant":
    "Ein früherer Lauf dieses Programms scheiterte, weil die Sandbox {what} gesperrt hält. Erlauben öffnet nur {what} für dieses Projekt, auch in späteren Chats; die Sandbox bleibt an.",
  "ask.permission.shell_file_access":
    "Shell-Dateizugriff – workspace_read / workspace_search sind die üblichen Tools: {detail}",
  "ask.permission.untrusted_destination":
    "diese Website für diesen Chat erreichen – du hast sie nicht genannt und sie stand in keinem bisherigen Ergebnis: {detail}",
  "ask.permission.untrusted_data_flow":
    "trotz nicht vertrauenswürdigem Inhalt ausführen – die Aktion übernimmt Text aus Web-/Tool-Ergebnissen: {detail}",
  "ask.permission.untrusted_shell_host":
    "ausführen – der Befehl greift auf {host} zu, das nur in Web-/Tool-Ergebnissen vorkam und das du nicht genannt hast: {detail}",
  "ask.permission.untrusted_shell_download_run":
    "ausführen – der Befehl führt eine Datei aus, die aus Web-/Tool-Ergebnissen heruntergeladen wurde: {detail}",
  "ask.permission.untrusted_shell_install":
    "ausführen – der Befehl installiert Pakete, während Web-/Tool-Ergebnisse in diesem Chat sind und sie genannt haben könnten: {detail}",
  "ask.permission.untrusted_host_grant":
    "Ein Ja gilt auch für spätere Befehle in diesem Chat, die denselben Host erreichen. Bei heruntergeladenen Dateien, Paketinstallationen und dauerhaft wirksamen Dateien wird weiter gefragt.",
  "ask.permission.untrusted_reuse_grant":
    "Ein Ja gilt in diesem Chat für weitere Übernahmen aus {source} in diese Datei.",
  "ask.permission.untrusted_shell_reuse_grant":
    "Ein Ja gilt auch für spätere Befehle in diesem Chat, die denselben Inhalt in der Sandbox wiederverwenden, solange sie kein Netzwerk-Tool starten, keine heruntergeladene Datei ausführen und keine Anweisungs- oder dauerhaft wirksame Datei nennen.",
  "ask.permission.untrusted_upload":
    "Dateien trotz nicht vertrauenswürdigem Inhalt senden – Web-/Tool-Ergebnisse sind in diesem Chat und die Seite könnte sie einsammeln: {detail}",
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
    "`{path}` schreiben – der Text verweist auf {host}, eine Adresse, die du nicht genannt hast, und stammt aus {source}.",
  "ask.permission.untrusted_write_publish":
    "veröffentlichen – der Text stammt aus {source}: {detail}",
  "ask.permission.project_instructions": "Dauerhafte Anweisungen dieses Projekts ändern: {detail}",
  "ask.permission.project_instructions_replaces":
    "Dauerhafte Anweisungen dieses Projekts ändern (ersetzt {count} Zeichen): {detail}",
  "ask.permission.subjects_one": "{tool}: {path}",
  "ask.permission.subjects_many": "{tool} ({count}):\n{paths}",
  "ask.permission.subjects_more": "und {count} weitere",
  "ask.permission.subjects_recursive": "{detail}\nVerzeichnisse werden samt allem darin gelöscht.",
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
  "ask.browser.open_no_url": "Seite öffnen (keine URL angegeben – der Aufruf wird fehlschlagen)",
  "ask.browser.open_new_tab": "{url} in einem neuen Tab öffnen",
  "ask.browser.new_empty_tab": "Neuen leeren Tab öffnen",
  "ask.browser.click": "{target} anklicken",
  "ask.browser.click_no_target": "Klicken (kein verwendbares Ziel – der Aufruf wird fehlschlagen)",
  "ask.browser.click_right": "{target} mit der rechten Maustaste anklicken",
  "ask.browser.click_middle": "{target} mit der mittleren Maustaste anklicken",
  "ask.browser.click_double": "{target} doppelklicken",
  "ask.browser.click_triple": "{target} dreifach anklicken",
  "ask.browser.click_times": "{action} ({count}-mal)",
  "ask.browser.click_holding": "{action}, dabei {keys} gedrückt halten",
  "ask.browser.hover": "Mauszeiger über {target} bewegen",
  "ask.browser.hover_no_target":
    "Mauszeiger bewegen (kein verwendbares Ziel – der Aufruf wird fehlschlagen)",
  "ask.browser.drag": "{from} auf {to} ziehen",
  "ask.browser.drag_no_target":
    "Ziehen (Start- und Zielobjekt sind nötig – der Aufruf wird fehlschlagen)",
  "ask.browser.set_value": "{target} auf „{text}“ setzen",
  "ask.browser.set_on": "{target} einschalten",
  "ask.browser.set_off": "{target} ausschalten",
  "ask.browser.select_options": "{options} in {target} auswählen",
  "ask.browser.set_value_none":
    "Feldwert setzen (kein verwendbares Feld oder kein Wert – der Aufruf wird fehlschlagen)",
  "ask.browser.find": "Elemente auf der Seite suchen",
  "ask.browser.viewport": "Darstellungsgröße der Seite ändern: {details}",
  "ask.browser.viewport_none":
    "Darstellungsgröße der Seite ändern (nichts zu ändern angegeben – der Aufruf wird fehlschlagen)",
  "ask.browser.batch": "{count} Browser-Schritte der Reihe nach ausführen:\n{steps}",
  "ask.browser.batch_step": "{n}. {action}",
  "ask.browser.batch_none":
    "Browser-Schritte ausführen (keine Schritte angegeben – der Aufruf wird fehlschlagen)",
  "ask.browser.type_no_text": "Tippen (kein Text angegeben – der Aufruf wird fehlschlagen)",
  "ask.browser.type_into": "„{text}“ in {target} eingeben",
  "ask.browser.focused_field": "das fokussierte Feld",
  "ask.browser.unusable_target": "ein unbrauchbares Ziel (der Aufruf wird fehlschlagen)",
  "ask.browser.replacing": "{action} (ersetzt den bisherigen Inhalt)",
  "ask.browser.then_enter": "{action}, dann Enter drücken",
  "ask.browser.press": "{key} drücken",
  "ask.browser.press_no_key": "Taste drücken (keine angegeben – der Aufruf wird fehlschlagen)",
  "ask.browser.scroll_to": "{target} in den sichtbaren Bereich scrollen",
  "ask.browser.scroll_screen": "Eine Bildschirmseite nach unten scrollen",
  "ask.browser.scroll_up": "{px} px nach oben scrollen",
  "ask.browser.scroll_down": "{px} px nach unten scrollen",
  "ask.browser.scroll_up_at": "{px} px nach oben scrollen (Position: {target})",
  "ask.browser.scroll_down_at": "{px} px nach unten scrollen (Position: {target})",
  "ask.browser.switch_tab": "Zu Tab {tab} wechseln",
  "ask.browser.close_tab": "Tab {tab} schließen",
  "ask.browser.switch_tab_none": "Tab wechseln (keiner angegeben)",
  "ask.browser.close_tab_none": "Tab schließen (keiner angegeben)",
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
    "Dialog der Seite beantworten (keiner ist offen – der Aufruf schlägt fehl)",
  "ask.browser.dialog_no_answer":
    "Dialog der Seite beantworten (weder Bestätigen noch Ablehnen angegeben – der Aufruf schlägt fehl)",
  "ask.browser.upload": "{files} auf die Seite hochladen",
  "ask.browser.upload_into": "{files} in {target} hochladen",
  "ask.browser.upload_no_files": "Dateien hochladen (keine angegeben – der Aufruf schlägt fehl)",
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
    "Vorsicht: Dieser Befehl {reason}. Der Wert würde im Kontext des Modells landen.",
  "ask.safety.secret_exposure_inside":
    "Vorsicht: Dieser Befehl {reason} (innerhalb des Projekts). Der Wert würde im Kontext des Modells landen.",
  "ask.safety.secret_exposure_outside":
    "Vorsicht: Dieser Befehl {reason} (AUSSERHALB des Projektordners). Der Wert würde im Kontext des Modells landen.",
  "ask.safety.destructive": "DESTRUKTIV: {reason} – lässt sich nicht rückgängig machen.",
  "ask.safety.destructive_inside":
    "DESTRUKTIV: {reason} innerhalb des Projekts – lässt sich nicht rückgängig machen.",
  "ask.safety.destructive_outside":
    "DESTRUKTIV: {reason} AUSSERHALB des Projektordners – lässt sich nicht rückgängig machen.",
  "ask.safety_reason.rm_recursive_or_forced": "rekursives/erzwungenes Löschen",
  "ask.safety_reason.rm_recursive_forced": "rekursives erzwungenes Löschen",
  "ask.safety_reason.raw_disk_write": "direktes Schreiben auf einen Datenträger",
  "ask.safety_reason.filesystem_format": "Formatieren eines Dateisystems",
  "ask.safety_reason.unrecoverable_overwrite": "unwiederbringliches Überschreiben",
  "ask.safety_reason.file_truncation": "Kürzen einer Datei",
  "ask.safety_reason.recursive_permission_change": "rekursive Änderung von Berechtigungen",
  "ask.safety_reason.discards_uncommitted": "Verwerfen nicht committeter Arbeit",
  "ask.safety_reason.deletes_untracked": "Löschen nicht versionierter Dateien",
  "ask.safety_reason.force_push": "Force-Push, der die Remote-Historie überschreibt",
  "ask.safety_reason.raw_device_write": "direktes Schreiben auf ein Gerät",
  "ask.safety_reason.no_preserve_root": "Abschalten des Schutzes für das Wurzelverzeichnis",
  "ask.safety_reason.find_delete": "Entfernen von Dateien mit find -delete",
  "ask.safety_reason.docker_volume_rm": "entfernt Docker-Volumes (Datenverlust)",
  "ask.safety_reason.docker_system_prune": "räumt Docker-Systemressourcen auf",
  "ask.safety_reason.docker_container_remove":
    "erzwungenes Entfernen oder Beenden von Docker-Containern",
  "ask.safety_reason.docker_compose_down_volumes": "compose down mit Volume-Entfernung",
  "ask.safety_reason.kubectl_delete": "löscht Kubernetes-Ressourcen",
  "ask.safety_reason.sql_drop_table": "DROP TABLE entfernt Tabellendaten",
  "ask.safety_reason.sql_truncate_table": "TRUNCATE TABLE entfernt Tabellendaten",
  "ask.safety_reason.sql_drop_database": "DROP DATABASE / SCHEMA entfernt eine ganze Datenbank",
  "ask.safety_reason.helm_uninstall": "deinstalliert ein Helm-Release",
  "ask.safety_reason.redis_flush": "FLUSHALL / FLUSHDB löscht Redis-Daten",
  "ask.safety_reason.pipe_to_shell": "Weiterleiten heruntergeladener Inhalte in eine Shell",
  "ask.safety_reason.shell_substitution":
    "Ausführen heruntergeladener Inhalte per Shell-Substitution",
  "ask.safety_reason.process_substitution":
    "Ausführen heruntergeladener Inhalte per Prozess-Substitution",
  "ask.safety_reason.secret_into_file":
    "schreibt etwas, das wie ein API-Schlüssel oder Token aussieht, in eine Datei",
  "ask.safety_reason.dumps_env": "gibt Umgebungsvariablen aus",
  "ask.safety_reason.prints_credential_var": "gibt eine Umgebungsvariable mit Zugangsdaten aus",
  "ask.safety_reason.reads_credentials_file": "liest eine Datei mit Zugangsdaten",
  "ask.safety_reason.reads_key_file": "liest eine Schlüssel- oder Zertifikatsdatei",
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
    "Skill „{skill}“ deklariert Hooks: Shell-Befehle, die Mokun auf diesem Computer ausführen würde, solange der Skill aktiv ist. {containment}",
  "ask.skill_hook.containment.sandboxed":
    "Sie laufen in derselben Sandbox wie die Shell-Befehle des Agenten: Sie können nur dort schreiben, wo diese es können (das Projekt, Temp- und Toolchain-Caches, der Statusordner des Skills), niemals in Mokuns Kopie des Pakets, und erhalten denselben Netzwerkzugang und dieselbe Umgebung.",
  "ask.skill_hook.containment.sandboxed_session_policy":
    "Sie laufen in derselben Sandbox wie die Shell-Befehle des Agenten; unter Windows wendet diese Sandbox (srt-win) nur ihre Sitzungsrichtlinie an – keine Schreibgrenzen pro Befehl und kein Verbergen von Mokuns eigenen Dateien pro Befehl.",
  "ask.skill_hook.containment.sandbox_off":
    "Die Shell-Sandbox ist in Mokuns Einstellungen aus, daher laufen sie wie die Shell-Befehle des Agenten: ohne Sandbox, mit den Rechten deines Benutzers.",
  "ask.skill_hook.containment.no_sandbox_helper":
    "Auf diesem Computer ist keine OS-Sandbox verfügbar, daher laufen sie wie die Shell-Befehle des Agenten: ohne Sandbox, mit den Rechten deines Benutzers.",
  "ask.skill_hook.containment.sandbox_required_unavailable":
    "Die Shell-Sandbox ist vorgeschrieben, auf diesem Computer aber nicht verfügbar, daher laufen sie nicht (ebenso wenig die Shell-Befehle des Agenten).",
  "ask.skill_hook.package": "Skill-Paket: {dir}",
  "ask.skill_hook.would_run":
    "Würde ausführen (jeden Befehl wie deklariert, mit dem Projektordner als Arbeitsverzeichnis):",
  "ask.skill_hook.hook": "Hook {n} – {trigger}:",
  "ask.skill_hook.trigger_matcher": "{event} mit Matcher {matcher}",
  "ask.skill_hook.trigger_tools": "{event} mit Matcher {matcher} → {tools}",
  "ask.skill_hook.every_tool": "jedes Tool",
  "ask.skill_hook.mcp_prefix": "Tools des MCP-Servers {server}, die mit {prefix} beginnen",
  "ask.skill_hook.mcp_server": "jedes Tool des MCP-Servers {server}",
  "ask.skill_hook.placeholders":
    "Mokun ersetzt die Pfad-Platzhalter `$CLAUDE_SKILL_DIR` / `$CLAUDE_PLUGIN_ROOT` (seine private Kopie dieses Pakets, angelegt bei deiner Freigabe), `$CLAUDE_PROJECT_DIR` (dieses Projekt) und `$CLAUDE_PLUGIN_DATA` (der Statusordner des Skills) durch diese Pfade; `$MOKUN_SKILL_ROOT` zeigt auf die Kopie.",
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
    "Die Freigabe fixiert genau dieses Paket, nicht das, was seine Befehle außerhalb davon erreichen. Ein Befehl, der im Projekt läuft, kann Code ausführen, den der Agent ändern kann: Git-Hooks und Git-Konfiguration (`core.hooksPath`, `core.fsmonitor`), `make`, `npx`, Test-Runner, Linter und ihre Konfigurationsdateien, jede Datei im Projekt oder den Statusordner des Skills. In der Sandbox kann dieser Code nicht mehr als die Shell-Befehle des Agenten; ohne Sandbox läuft er mit den Rechten deines Benutzers. Erlaube das nur, wenn du diesem Skill und diesen Befehlen vertraust.",
  "ask.skill_hook.ask_again":
    "Jede Änderung am Paket fragt erneut. Wenn du ablehnst, bleiben die Hooks aus, und Mokun fragt nach einem Neustart erneut.",
  "ask.skill_hook.approve": "Diese Hooks erlauben",
  "ask.skill_hook.deny": "Nicht ausführen",
  "ask.card.title_blocked": "Diese Aktion ist blockiert",
  "ask.card.title_outside_write": "Schreiben außerhalb des Projekts",
  "ask.card.title_approval": "Freigabe nötig",
  "ask.card.title_batch": "{count} Änderungen anwenden?",
  "ask.card.mode_why": "Freigabemodus: Vor Änderungen fragen",
  "ask.card.title_browser": "Diese Browser-Aktion erlauben?",
  "ask.card.title_stdin": "Eingabe für Shell-Aufgabe freigeben?",
  "ask.card.title_command": "Diesen Befehl ausführen?",
  "ask.card.title_dry_run": "Simulation: {tool} echt ausführen?",
  "ask.card.dry_run_explain":
    "Das ist ein Tool einer verbundenen App; Mokun kann nicht sagen, was es ändert.",
  "ask.card.sub_agent": "Sub-Agent {name} · {detail}",
  "ask.card.sub_agent_only": "Sub-Agent {name}",
  "ask.card.shell_stdin": "Shell-Aufgabe · stdin",
  "ask.card.browser": "Browser",
  "ask.card.always": "Immer",
  "ask.card.always_path": "Alles in {folder}",
  "ask.card.always_chat": "{label}: nur in diesem Chat",
  "ask.card.always_on": "Immer auf {label}",
  "ask.card.always_prefix": "Befehle, die mit {first} beginnen",
  "ask.card.always_prefix_more": "Befehle, die mit {first} beginnen, und {count} weitere",
  "ask.card.always_mcp_tool": "Dieses Tool: {tool}",
  "ask.card.always_mode": "Änderungen in diesem Chat erlauben",
  "ask.card.help_path": "Schreibzugriffe in {folder} immer erlauben",
  "ask.card.help_chat":
    "{label} nur in diesem Chat erlauben. Nichts wird gespeichert; es endet mit dem Chat.",
  "ask.card.help_on": "Auf {label} immer erlauben",
  "ask.card.help_browser":
    "Solche Browser-Aktionen auf {label} immer erlauben. Entfernen unter Einstellungen › Shell › Berechtigungsregeln.",
  "ask.card.help_browser_control":
    "Klicks, Eingaben und Skripte auf {label} immer erlauben. Entfernen unter Einstellungen › Shell › Berechtigungsregeln.",
  "ask.card.help_prefix": "Immer erlauben: {commands}",
  "ask.card.help_mcp_tool": "Dieses MCP-Tool immer erlauben",
  "ask.card.help_mode": "Schaltet diesen Chat auf „Änderungen annehmen“ um",
  "ask.field.yes": "Ja",
  "ask.field.no": "Nein",
  "ask.field.hidden": "Verborgen",
  "ask.field.item": "{label} {n}",
  "ask.field.more": (a) => (a.count === 1 ? "1 weiteres Feld" : `${a.count} weitere Felder`)
};
