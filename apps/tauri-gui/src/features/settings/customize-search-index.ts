/**
 * The rows of a project's settings for the one settings search (Swift `SettingsSearchIndex`): each maps
 * to a pane of the project, so a hit lands on the right page.
 */

import { CUSTOMIZE_PANES, type CustomizePaneId } from "../../application/shell-modal.js";
import { uiText } from "../../i18n/ui-text.js";
import { searchTokens } from "./settings-search-index.js";

export interface CustomizeSearchHit {
  id: string;
  pane: CustomizePaneId;
  title: string;
  subtitle: string | null;
  /** Only a code project has this row. */
  codeOnly?: true;
}

const projectRow = (
  id: string,
  pane: CustomizePaneId,
  title: string,
  subtitle: string | null = null
): CustomizeSearchHit => ({ id, pane, title, subtitle });

const codeRow = (...args: Parameters<typeof projectRow>): CustomizeSearchHit => ({
  ...projectRow(...args),
  codeOnly: true
});

export const CUSTOMIZE_SEARCH_ROWS: readonly CustomizeSearchHit[] = [
  projectRow(
    "customize.memory.auto",
    "memory",
    uiText("settings.searchRows.customize.memory.auto.title"),
    uiText("settings.searchRows.customize.memory.auto.subtitle")
  ),
  projectRow(
    "customize.memory.chatSpace",
    "memory",
    uiText("settings.searchRows.customize.memory.chatSpace.title")
  ),
  projectRow(
    "customize.index.search",
    "index",
    uiText("settings.searchRows.customize.index.search.title"),
    uiText("settings.searchRows.customize.index.search.subtitle")
  ),
  projectRow(
    "customize.index.rerank",
    "index",
    uiText("settings.searchRows.customize.index.rerank.title"),
    uiText("settings.searchRows.customize.index.rerank.subtitle")
  ),
  projectRow(
    "customize.security.sandbox",
    "security",
    uiText("shellSecurity.sandbox.title"),
    uiText("shellSecurity.internet.title")
  ),
  projectRow(
    "customize.security.alwaysAllowed",
    "security",
    uiText("shellSecurity.grants.title"),
    uiText("settings.searchRows.shell.allowlist.subtitle")
  ),
  codeRow(
    "customize.security.writes",
    "security",
    uiText("settings.project.writes.ask"),
    uiText("settings.searchRows.customize.security.writes.subtitle")
  ),
  codeRow("customize.security.rules", "security", uiText("shellSecurity.rules.title")),
  codeRow(
    "customize.security.hooks",
    "security",
    uiText("shellSecurity.hooks.title"),
    "hooks.json"
  ),
  codeRow(
    "customize.security.npm",
    "security",
    uiText("shellSecurity.npm.title"),
    uiText("settings.searchRows.customize.security.npm.subtitle")
  ),
  projectRow("customize.mcp", "mcp", uiText("settings.searchRows.customize.mcp.title")),
  projectRow("customize.skills", "skills", uiText("settings.searchRows.customize.skills.title")),
  projectRow(
    "customize.docsync",
    "docsync",
    CUSTOMIZE_PANES.docsync.title,
    uiText("settings.searchRows.customize.docsync.subtitle")
  )
];

function customizeBlob(hit: CustomizeSearchHit): string {
  return [hit.title, hit.subtitle, CUSTOMIZE_PANES[hit.pane].title, hit.pane, "project"]
    .filter((part): part is string => typeof part === "string")
    .join(" ")
    .toLowerCase();
}

/** Project-group rows the current surface offers (Swift `customizeHits`). */
export function customizeSearchHits(
  query: string,
  panes: readonly CustomizePaneId[]
): CustomizeSearchHit[] {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return [];
  const isCode = panes.includes("docsync");
  return CUSTOMIZE_SEARCH_ROWS.filter((hit) => {
    if (!panes.includes(hit.pane) || (hit.codeOnly && !isCode)) return false;
    const blob = customizeBlob(hit);
    return tokens.every((token) => blob.includes(token));
  });
}
