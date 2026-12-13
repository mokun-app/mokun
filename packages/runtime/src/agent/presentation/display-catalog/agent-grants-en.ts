import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "en". */
export const AGENT_GRANT_TEXT_EN: AgentGrantWords = {
  none: "Without permissions the automation asks before every action.",
  frame: "Without asking you, this automation may {clauses}. Everything else asks first.",
  separator: ", ",
  lastSeparator: " and ",
  readAny: "read any file",
  readIn: "read files in {names}",
  editAny: "change any file",
  editIn: "change files in {names}",
  deleteAny: "delete any file",
  deleteIn: "delete files in {names}",
  searchWeb: "search the web",
  fetchAny: "open any web page",
  fetchFrom: "open pages on {names}",
  browserAny: "use the browser on any site",
  browserOn: "use the browser on {names}",
  shellAny: "run any command",
  shellRun: "run {names}",
  useServers: "use {names}",
  useOther: "use other tools",
  kindRead: "Read files",
  kindEdit: "Edit files",
  kindDelete: "Delete files",
  kindSearch: "Search the web",
  kindFetch: "Open web pages",
  kindBrowser: "Use the browser",
  kindShell: "Run a command",
  kindServer: "Use {names}",
  kindOther: "Use a tool"
};
