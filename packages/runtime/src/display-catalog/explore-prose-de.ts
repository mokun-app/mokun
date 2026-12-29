/** Explore-chip prose in German (display catalog). */

import type { ExploreProseTable } from "./explore-prose-en.js";

export const EXPLORE_PROSE_DE: ExploreProseTable = {
  "explore.read": (a) =>
    a.count === 1 ? `${a.count} Datei erkundet` : `${a.count} Dateien erkundet`,
  "explore.searches": (a) => (a.count === 1 ? `${a.count} Suche` : `${a.count} Suchen`),
  "explore.edited": (a) =>
    a.count === 1 ? `${a.count} Datei bearbeitet` : `${a.count} Dateien bearbeitet`,
  "explore.commands": (a) => (a.count === 1 ? `${a.count} Befehl` : `${a.count} Befehle`),
  "explore.history": (a) =>
    a.count === 1
      ? `${a.count} Schritt im Projektverlauf`
      : `${a.count} Schritte im Projektverlauf`,
  "explore.files": (a) => (a.count === 1 ? `${a.count} Datei` : `${a.count} Dateien`),
  "explore.knowledge": (a) =>
    a.count === 1 ? `${a.count} Wissensabruf` : `${a.count} Wissensabrufe`,
  "explore.browser": (a) =>
    a.count === 1 ? `${a.count} Browser-Schritt` : `${a.count} Browser-Schritte`,
  "explore.agents": (a) => (a.count === 1 ? `${a.count} Sub-Agent` : `${a.count} Sub-Agents`),
  "explore.server": (a) =>
    a.count === 1 ? `${a.server}, ${a.count} Schritt` : `${a.server}, ${a.count} Schritte`,
  "explore.steps": (a) => (a.count === 1 ? `${a.count} Schritt` : `${a.count} Schritte`)
};
