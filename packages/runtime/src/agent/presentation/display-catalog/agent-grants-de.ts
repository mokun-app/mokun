import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "de". */
export const AGENT_GRANT_TEXT_DE: AgentGrantWords = {
  none: "Ohne Berechtigungen fragt die Automation vor jeder Aktion nach.",
  frame: "Ohne dich zu fragen darf diese Automation {clauses}. Alles andere fragt zuerst nach.",
  separator: ", ",
  lastSeparator: " und ",
  readAny: "jede Datei lesen",
  readIn: "Dateien in {names} lesen",
  editAny: "jede Datei ändern",
  editIn: "Dateien in {names} ändern",
  deleteAny: "jede Datei löschen",
  deleteIn: "Dateien in {names} löschen",
  searchWeb: "im Web suchen",
  fetchAny: "jede Webseite öffnen",
  fetchFrom: "Seiten auf {names} öffnen",
  browserAny: "den Browser auf jeder Seite nutzen",
  browserOn: "den Browser auf {names} nutzen",
  shellAny: "beliebige Befehle ausführen",
  shellRun: "{names} ausführen",
  useServers: "{names} nutzen",
  useOther: "weitere Tools nutzen",
  kindRead: "Dateien lesen",
  kindEdit: "Dateien ändern",
  kindDelete: "Dateien löschen",
  kindSearch: "Im Web suchen",
  kindFetch: "Webseiten öffnen",
  kindBrowser: "Den Browser nutzen",
  kindShell: "Einen Befehl ausführen",
  kindServer: "{names} nutzen",
  kindOther: "Ein Tool nutzen"
};
