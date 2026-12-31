import type { PhraseTemplate } from "./step-prose-en.js";
import type { AgentRefusalProseKey } from "./agent-refusal-prose-en.js";

/** The handle and rule refusals in the catalog language "de". */
export const AGENT_REFUSAL_PROSE_DE: Readonly<Record<AgentRefusalProseKey, PhraseTemplate>> = {
  "handle.error.characters":
    "Verwende Buchstaben, Ziffern, - und _ (bis zu {max} Zeichen, beginnend mit einem Buchstaben oder einer Ziffer).",
  "handle.error.length":
    "Verwende Buchstaben, Ziffern, - und _ (bis zu {max} Zeichen, beginnend mit einem Buchstaben oder einer Ziffer).",
  "handle.error.reserved": "Dieses Kürzel ist für einen integrierten Sub-Agenten reserviert.",
  "handle.error.taken": "Eine andere Automation verwendet dieses Kürzel bereits. Versuche @{name}.",
  "grant.error.not_a_connection": "„{name}“ ist keine Verbindung dieser App",
  "grant.error.tool_not_of": "„{tool}“ ist kein Tool von „{server}“",
  "grant.error.tool_not_listed": "„{tool}“ ist derzeit kein aufgeführtes Tool",
  "grant.error.folder_needs_path": "Ein Ordner braucht einen Pfad",
  "grant.error.folder_is_home": "Wähle einen Ordner innerhalb deines Benutzerordners",
  "grant.error.folder_not_absolute":
    "Verwende einen absoluten Pfad oder einen, der mit ~/ beginnt.",
  "grant.error.folder_too_broad":
    "Dieser Ordner ist zu weit gefasst: Wähle einen Unterordner (nicht den Benutzerordner, ein Laufwerk oder ein Volume selbst).",
  "grant.error.folder_system_folder":
    "Systemordner und Ordner mit Zugangsdaten oder App-Daten (~/.ssh, ~/Library, die Mokun-Einstellungen) sind gesperrt.",
  "grant.error.folder_outside_home":
    "Ordner müssen im Benutzerordner oder auf einem eingehängten Volume liegen (/Volumes, /mnt, /media oder ein anderes Laufwerk).",
  "grant.error.folder_hidden_folder":
    "Ordner, die direkt im Benutzerordner liegen und mit einem Punkt beginnen (~/.config), sind gesperrt.",
  "grant.error.not_a_website": "„{host}“ ist keine Webadresse",
  "grant.error.local_needs_port":
    "„{host}“ ist dieser Computer: Gib den Port an, zum Beispiel {host}:5173",
  "grant.error.shared_suffix":
    "„{host}“ umfasst alle Websites darunter: Gib eine einzelne Website an",
  "grant.error.not_public_site": "„{host}“ ist keine öffentliche Website",
  "grant.error.command_empty": "Eine Befehlsregel braucht einen Befehl",
  "grant.error.command_not_plain":
    "„{command}“ ist kein einzelner Befehl: Erlaube jeden Befehl einzeln, ohne Umleitungen oder verschachtelte Shells",
  "grant.error.command_not_rule": "„{command}“ ist keine Befehlsregel",
  "grant.error.not_a_rule": "„{rule}“ ist keine Berechtigungsregel",
  "grant.error.too_many_rules": "Eine Automation kann höchstens {max} Regeln enthalten",
  "grant.error.rule_too_long": "Eine Regel ist zu lang",
  "run.error.attachment_gone":
    "Eine angehängte Datei ist nicht mehr verfügbar. Hänge sie erneut an.",
  "run.error.script_attachments": "Eine Skript-Automation nimmt keine Anhänge an.",
  "run.error.script_dry_run": "Eine Skript-Automation lässt sich nicht als Simulation prüfen.",
  "run.error.wrong_runtime": "Automationen laufen im Chat von Mokun, nicht in einem Code-Projekt.",
  "trigger.error.folder_refused": "Der Ordner {folder} kann nicht beobachtet werden. {reason}",
  "trigger.error.folder_unwatchable": "Mokun kann den Ordner {folder} nicht beobachten: {detail}",
  "trigger.error.watch_stopped": "Mokun beobachtet den Ordner {folder} nicht mehr.",
  "trigger.error.pull_request_unreachable":
    "Mokun kann die Pull Requests auf GitHub nicht lesen: {detail}",
  "trigger.error.pull_request_no_project":
    "Ein Auslöser für Pull Requests funktioniert nur in einem Code-Projekt."
};
