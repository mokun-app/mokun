import type { AgentGrantWords } from "./agent-grant-text-types.js";

/** The grant summary words in the catalog language "es". */
export const AGENT_GRANT_TEXT_ES: AgentGrantWords = {
  none: "Sin permisos, la automatización pregunta antes de cada acción.",
  frame:
    "Sin preguntarte, esta automatización puede {clauses}. Para todo lo demás, pregunta primero.",
  separator: ", ",
  lastSeparator: " y ",
  readAny: "leer cualquier archivo",
  readIn: "leer archivos en {names}",
  editAny: "modificar cualquier archivo",
  editIn: "modificar archivos en {names}",
  deleteAny: "eliminar cualquier archivo",
  deleteIn: "eliminar archivos en {names}",
  searchWeb: "buscar en la web",
  fetchAny: "abrir cualquier página web",
  fetchFrom: "abrir páginas de {names}",
  browserAny: "usar el navegador en cualquier sitio",
  browserOn: "usar el navegador en {names}",
  shellAny: "ejecutar cualquier comando",
  shellRun: "ejecutar {names}",
  useServers: "usar {names}",
  useOther: "usar otras herramientas",
  kindRead: "Leer archivos",
  kindEdit: "Modificar archivos",
  kindDelete: "Eliminar archivos",
  kindSearch: "Buscar en la web",
  kindFetch: "Abrir páginas web",
  kindBrowser: "Usar el navegador",
  kindShell: "Ejecutar un comando",
  kindServer: "Usar {names}",
  kindOther: "Usar una herramienta"
};
