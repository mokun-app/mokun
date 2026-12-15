/**
 * Row-level settings search — replica of Swift `SettingsSearchIndex`
 * (`SettingsSearchIndex.swift`). Settings rows map to an app-wide category;
 * per-project rows map to a pane of the window's project group, so one search
 * finds both and lands on the right page. Matching: every whitespace token must
 * occur in the row blob (title, subtitle, place, category search terms).
 */

import type { CustomizePaneId } from "../../application/shell-modal.js";
import { CUSTOMIZE_PANES } from "../../application/shell-modal.js";
import {
  SETTINGS_NAV,
  settingsCategoryMatches,
  type SettingsCategoryEntry,
  type SettingsCategoryId
} from "./settings-categories.js";
import { uiText } from "../../i18n/ui-text.js";
import { KEYBOARD_SHORTCUT_DEFAULTS } from "./KeyboardSettings.js";
import type { ProviderPaneTarget } from "../providers/provider-pane-intent.js";

export interface SettingsSearchHit {
  id: string;
  category: SettingsCategoryId;
  title: string;
  subtitle: string | null;
  /** Where on the Providers page the result lands. */
  target?: ProviderPaneTarget;
}

export interface CustomizeSearchHit {
  id: string;
  pane: CustomizePaneId;
  title: string;
  subtitle: string | null;
}

const row = (
  id: string,
  category: SettingsCategoryId,
  title: string,
  subtitle: string | null = null
): SettingsSearchHit => ({ id, category, title, subtitle });

const projectRow = (
  id: string,
  pane: CustomizePaneId,
  title: string,
  subtitle: string | null = null
): CustomizeSearchHit => ({ id, pane, title, subtitle });

export const SETTINGS_SEARCH_ROWS: readonly SettingsSearchHit[] = [
  row(
    "providers.keys",
    "providers",
    uiText("settings.searchRows.providers.keys.title"),
    uiText("settings.searchRows.providers.keys.subtitle")
  ),
  row(
    "providers.default",
    "providers",
    uiText("settings.searchRows.providers.default.title"),
    uiText("settings.searchRows.providers.default.subtitle")
  ),
  row(
    "providers.custom",
    "providers",
    uiText("settings.searchRows.providers.custom.title"),
    uiText("settings.searchRows.providers.custom.subtitle")
  ),
  {
    ...row(
      "providers.limits",
      "providers",
      uiText("providerPane.search.limitsTitle"),
      uiText("providerPane.search.limitsSubtitle")
    ),
    target: { kind: "allModels" }
  },
  {
    ...row(
      "providers.add",
      "providers",
      uiText("providerPane.search.addTitle"),
      uiText("providerPane.search.addSubtitle")
    ),
    target: { kind: "add" }
  },

  row(
    "personalization.length",
    "personalization",
    uiText("personalization.length.label"),
    uiText("settings.searchRows.personalization.length")
  ),
  row(
    "personalization.tone",
    "personalization",
    uiText("personalization.tone.label"),
    uiText("settings.searchRows.personalization.tone")
  ),
  row(
    "personalization.structure",
    "personalization",
    uiText("personalization.structure.label"),
    uiText("personalization.structure.detail")
  ),
  row("personalization.emoji", "personalization", uiText("personalization.emoji.detail")),
  row(
    "personalization.language",
    "personalization",
    uiText("personalization.language.label"),
    uiText("settings.searchRows.personalization.language")
  ),
  row("personalization.name", "personalization", uiText("personalization.preferredName.label")),
  row("personalization.about", "personalization", uiText("personalization.aboutUser.label")),
  row(
    "personalization.instructions",
    "personalization",
    uiText("personalization.instructions.label")
  ),

  row(
    "context.tokens",
    "context",
    uiText("settings.searchRows.context.tokens.title"),
    uiText("settings.searchRows.context.tokens.subtitle")
  ),
  row(
    "context.auto",
    "context",
    uiText("settings.searchRows.context.auto.title"),
    uiText("settings.searchRows.context.auto.subtitle")
  ),
  row(
    "context.buffer",
    "context",
    uiText("settings.searchRows.context.buffer.title"),
    uiText("settings.searchRows.context.buffer.subtitle")
  ),

  row(
    "appearance.theme",
    "appearance",
    uiText("settings.searchRows.appearance.theme.title"),
    uiText("settings.searchRows.appearance.theme.subtitle")
  ),
  row(
    "appearance.language",
    "appearance",
    uiText("settings.searchRows.appearance.language.title"),
    uiText("settings.searchRows.appearance.language.subtitle")
  ),
  row("appearance.font", "appearance", uiText("settings.searchRows.appearance.font.title")),
  row(
    "appearance.tokenCounts",
    "appearance",
    uiText("settings.searchRows.appearance.tokenCounts.title")
  ),
  row(
    "appearance.reveal",
    "appearance",
    uiText("settings.searchRows.appearance.reveal.title"),
    uiText("settings.searchRows.appearance.reveal.subtitle")
  ),
  row(
    "appearance.density",
    "appearance",
    uiText("settings.searchRows.appearance.density.title"),
    uiText("settings.searchRows.appearance.density.subtitle")
  ),
  row(
    "appearance.pet",
    "appearance",
    uiText("settings.searchRows.appearance.pet.title"),
    uiText("settings.searchRows.appearance.pet.subtitle")
  ),
  row(
    "appearance.mapLookup",
    "appearance",
    uiText("settings.searchRows.appearance.mapLookup.title"),
    uiText("settings.searchRows.appearance.mapLookup.subtitle")
  ),
  row(
    "appearance.inspector",
    "appearance",
    uiText("settings.searchRows.appearance.inspector.title"),
    uiText("settings.searchRows.appearance.inspector.subtitle")
  ),

  row(
    "chats.folder",
    "chats",
    uiText("settings.searchRows.chats.folder.title"),
    uiText("settings.searchRows.chats.folder.subtitle")
  ),
  row("chats.imageSize", "chats", uiText("settings.searchRows.chats.imageSize.title")),
  row(
    "chats.notifications",
    "chats",
    uiText("settings.searchRows.chats.notifications.title"),
    uiText("settings.searchRows.chats.notifications.subtitle")
  ),
  row(
    "chats.loginItem",
    "chats",
    uiText("settings.schema.chats.loginItem"),
    uiText("settings.schema.chats.loginItemDetail")
  ),
  row(
    "chats.designEverywhere",
    "chats",
    uiText("settings.searchRows.chats.designEverywhere.title")
  ),
  row(
    "chats.defaultDesignSystem",
    "chats",
    uiText("settings.searchRows.chats.defaultDesignSystem.title")
  ),

  row(
    "web.engine",
    "webSearch",
    uiText("settings.searchRows.web.engine.title"),
    uiText("settings.searchRows.web.engine.subtitle")
  ),
  row(
    "web.apiKey",
    "webSearch",
    uiText("settings.schema.web.apiKey"),
    uiText("settings.searchRows.web.apiKey.subtitle")
  ),
  row("web.brave", "webSearch", uiText("settings.searchRows.web.brave.title")),
  row("web.searxng", "webSearch", uiText("settings.searchRows.web.searxng.title")),
  row("web.developerMode", "webSearch", uiText("settings.schema.browserPane.developerMode")),
  row("web.browserEngine", "webSearch", uiText("settings.schema.browserPane.searchEngine")),
  row(
    "web.fetch",
    "webSearch",
    uiText("settings.searchRows.web.fetch.title"),
    uiText("settings.searchRows.web.fetch.subtitle")
  ),

  row(
    "shell.allowlist",
    "shell",
    uiText("settings.searchRows.shell.allowlist.title"),
    uiText("settings.searchRows.shell.allowlist.subtitle")
  ),
  row(
    "shell.permissionRules",
    "shell",
    uiText("settings.searchRows.shell.permissionRules.title"),
    uiText("settings.searchRows.shell.permissionRules.subtitle")
  ),

  row("voice.voice", "voice", uiText("settings.searchRows.voice.voice.title")),
  row("voice.speed", "voice", uiText("settings.searchRows.voice.speed.title")),
  row("voice.output", "voice", uiText("settings.searchRows.voice.output.title")),
  row("voice.mic", "voice", uiText("settings.searchRows.voice.mic.title")),
  row("voice.terms", "voice", uiText("settings.searchRows.voice.terms.title")),

  row(
    "dataImport.start",
    "dataImport",
    uiText("importAssistants.settings.import"),
    uiText("importAssistants.chooser.memories.sources")
  ),

  row("backup.password", "backup", uiText("settings.backup.encrypt")),
  row(
    "backup.export",
    "backup",
    uiText("settings.searchRows.backup.export.title"),
    uiText("settings.searchRows.backup.export.subtitle")
  ),
  row(
    "backup.import",
    "backup",
    uiText("settings.searchRows.backup.import.title"),
    uiText("settings.searchRows.backup.import.subtitle")
  ),

  row(
    "backup.rebuildIndex",
    "backup",
    uiText("settings.projectIndex.rebuild"),
    uiText("settings.searchRows.backup.rebuildIndex.subtitle")
  ),

  row(
    "companion.enable",
    "companion",
    uiText("settings.searchRows.companion.enable.title"),
    uiText("settings.searchRows.companion.enable.subtitle")
  ),
  row("companion.port", "companion", uiText("settings.searchRows.companion.port.title")),

  row(
    "privacy.local",
    "privacy",
    uiText("settings.searchRows.privacy.local.title"),
    uiText("settings.searchRows.privacy.local.subtitle")
  ),
  row(
    "privacy.telemetry",
    "privacy",
    uiText("settings.searchRows.privacy.telemetry.title"),
    uiText("settings.searchRows.privacy.telemetry.subtitle")
  ),
  row(
    "privacy.appManagement",
    "privacy",
    uiText("settings.searchRows.privacy.appManagement.title"),
    uiText("settings.searchRows.privacy.appManagement.subtitle")
  ),

  row(
    "keyboard.shortcuts",
    "keyboard",
    uiText("settings.searchRows.keyboard.shortcuts.title"),
    uiText("settings.searchRows.keyboard.shortcuts.subtitle")
  ),
  ...KEYBOARD_SHORTCUT_DEFAULTS.map((shortcut) =>
    row(
      `keyboard.${shortcut.id}`,
      "keyboard",
      shortcut.title,
      uiText("settings.searchRows.keyboard.hotkey")
    )
  ),

  row(
    "adv.timeout",
    "advanced",
    uiText("settings.searchRows.adv.timeout.title"),
    uiText("settings.searchRows.adv.timeout.subtitle")
  ),
  row(
    "adv.retries",
    "advanced",
    uiText("settings.searchRows.adv.retries.title"),
    uiText("settings.searchRows.adv.retries.subtitle")
  ),
  row(
    "adv.onDeviceModels",
    "advanced",
    uiText("settings.searchRows.adv.onDeviceModels.title"),
    uiText("settings.searchRows.adv.onDeviceModels.subtitle")
  ),
  row(
    "adv.caveman",
    "advanced",
    uiText("settings.searchRows.adv.caveman.title"),
    uiText("settings.searchRows.adv.caveman.subtitle")
  ),
  row(
    "adv.toon",
    "advanced",
    uiText("settings.searchRows.adv.toon.title"),
    uiText("settings.searchRows.adv.toon.subtitle")
  ),
  row(
    "adv.export",
    "advanced",
    uiText("settings.searchRows.adv.export.title"),
    uiText("settings.searchRows.adv.settingsFile")
  ),
  row(
    "adv.import",
    "advanced",
    uiText("settings.searchRows.adv.import.title"),
    uiText("settings.searchRows.adv.settingsFile")
  ),
  row(
    "adv.welcome",
    "advanced",
    uiText("settings.welcome.replay"),
    uiText("settings.welcome.onboarding")
  ),
  row("adv.reset", "advanced", uiText("settings.searchRows.adv.reset.title")),
  row("adv.licenses", "advanced", uiText("licenses.row"), uiText("licenses.detail")),
  row(
    "adv.budget",
    "advanced",
    uiText("settings.searchRows.adv.budget.title"),
    uiText("settings.searchRows.adv.budget.subtitle")
  ),
  row(
    "adv.harness",
    "advanced",
    uiText("settings.searchRows.adv.harness.title"),
    uiText("settings.searchRows.adv.harness.subtitle")
  )
];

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
    "customize.subagents",
    "subAgents",
    uiText("settings.searchRows.customize.subagents.title"),
    uiText("settings.searchRows.customize.subagents.subtitle")
  ),
  projectRow(
    "customize.security.sandbox",
    "security",
    uiText("settings.searchRows.customize.security.sandbox.title"),
    uiText("settings.searchRows.customize.security.sandbox.subtitle")
  ),
  projectRow(
    "customize.security.writes",
    "security",
    uiText("settings.searchRows.customize.security.writes.title"),
    uiText("settings.searchRows.customize.security.writes.subtitle")
  ),
  projectRow(
    "customize.security.hooks",
    "security",
    uiText("settings.searchRows.customize.security.hooks.title"),
    "hooks.json"
  ),
  projectRow(
    "customize.security.skillHooks",
    "security",
    uiText("settings.searchRows.customize.security.skillHooks.title")
  ),
  projectRow(
    "customize.security.npm",
    "security",
    uiText("settings.searchRows.customize.security.npm.title"),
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

function searchTokens(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function categoryEntry(id: SettingsCategoryId): SettingsCategoryEntry | undefined {
  return SETTINGS_NAV.find((entry) => entry.id === id);
}

function settingsBlob(hit: SettingsSearchHit): string {
  const category = categoryEntry(hit.category);
  return [hit.title, hit.subtitle, category?.label, ...(category?.searchTerms ?? [])]
    .filter((part): part is string => typeof part === "string")
    .join(" ")
    .toLowerCase();
}

function customizeBlob(hit: CustomizeSearchHit): string {
  return [hit.title, hit.subtitle, CUSTOMIZE_PANES[hit.pane].title, hit.pane, "project"]
    .filter((part): part is string => typeof part === "string")
    .join(" ")
    .toLowerCase();
}

/** Settings rows matching every token; `allowed` drops capability-hidden categories. */
export function settingsSearchHits(
  query: string,
  allowed: readonly SettingsCategoryId[] = SETTINGS_NAV.map((entry) => entry.id),
  /** Results the static rows cannot know, already matched to the query (provider names). */
  extra: ReadonlyArray<SettingsSearchHit> = []
): SettingsSearchHit[] {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return [];
  const rows = SETTINGS_SEARCH_ROWS.filter((hit) => {
    if (!allowed.includes(hit.category)) return false;
    const blob = settingsBlob(hit);
    return tokens.every((token) => blob.includes(token));
  });
  return [...rows, ...extra];
}

/** Project-group rows the current surface offers (Swift `customizeHits`). */
export function customizeSearchHits(
  query: string,
  panes: readonly CustomizePaneId[]
): CustomizeSearchHit[] {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return [];
  return CUSTOMIZE_SEARCH_ROWS.filter((hit) => {
    if (!panes.includes(hit.pane)) return false;
    const blob = customizeBlob(hit);
    return tokens.every((token) => blob.includes(token));
  });
}

/** Categories with a row hit first, then those matching by title / terms. */
export function settingsCategoriesMatching<
  T extends { id: string; label: string; searchTerms: readonly string[] }
>(query: string, categories: readonly T[]): T[] {
  if (query.trim().length === 0) return [...categories];
  const allowed = categories.map((entry) => entry.id as SettingsCategoryId);
  const ordered: T[] = [];
  const seen = new Set<string>();
  for (const hit of settingsSearchHits(query, allowed)) {
    const entry = categories.find((candidate) => candidate.id === hit.category);
    if (entry && !seen.has(entry.id)) {
      seen.add(entry.id);
      ordered.push(entry);
    }
  }
  for (const entry of categories) {
    if (!seen.has(entry.id) && settingsCategoryMatches(entry, query)) {
      seen.add(entry.id);
      ordered.push(entry);
    }
  }
  return ordered;
}
