/** Explore-chip prose in Spanish (display catalog). */

import type { ExploreProseTable } from "./explore-prose-en.js";

export const EXPLORE_PROSE_ES: ExploreProseTable = {
  "explore.read": (a) =>
    a.count === 1 ? `${a.count} archivo explorado` : `${a.count} archivos explorados`,
  "explore.searches": (a) => (a.count === 1 ? `${a.count} búsqueda` : `${a.count} búsquedas`),
  "explore.edited": (a) =>
    a.count === 1 ? `${a.count} archivo editado` : `${a.count} archivos editados`,
  "explore.commands": (a) => (a.count === 1 ? `${a.count} comando` : `${a.count} comandos`),
  "explore.history": (a) =>
    a.count === 1
      ? `${a.count} paso en el historial del proyecto`
      : `${a.count} pasos en el historial del proyecto`,
  "explore.files": (a) => (a.count === 1 ? `${a.count} archivo` : `${a.count} archivos`),
  "explore.knowledge": (a) => (a.count === 1 ? `${a.count} consulta` : `${a.count} consultas`),
  "explore.browser": (a) =>
    a.count === 1 ? `${a.count} paso en el navegador` : `${a.count} pasos en el navegador`,
  "explore.agents": (a) => (a.count === 1 ? `${a.count} subagente` : `${a.count} subagentes`),
  "explore.server": (a) =>
    a.count === 1 ? `${a.server}, ${a.count} paso` : `${a.server}, ${a.count} pasos`,
  "explore.steps": (a) => (a.count === 1 ? `${a.count} paso` : `${a.count} pasos`)
};
