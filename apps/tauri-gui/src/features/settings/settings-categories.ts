/**
 * Settings category registry — replica of Swift `SettingsCategory`
 * (`SettingsCategories.swift`): app-wide panes only, in display order, with
 * titles, glyphs (Phosphor stand-ins for the SF Symbols) and search terms.
 * Labels and descriptions come from the UI catalog; search terms stay English
 * synonyms beside the localized label (identifiers and product names). What a
 * project decides for itself is the window's second group
 * (`application/shell-modal.ts`); a concept decided at both levels is one
 * category here (`application/settings-destination.ts`). Availability is a capability fact, never a
 * platform sniff: Voice renders only where the desktop build can actually
 * dictate or read aloud.
 */

import type { ClientCapabilities } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";

export type SettingsCategoryId =
  | "providers"
  | "personalization"
  | "skills"
  | "connectors"
  | "memory"
  | "context"
  | "appearance"
  | "chats"
  | "activeTools"
  | "webSearch"
  | "shell"
  | "voice"
  | "languageServers"
  | "dataImport"
  | "backup"
  | "companion"
  | "privacy"
  | "keyboard"
  | "advanced";

export interface SettingsCategoryEntry {
  id: SettingsCategoryId;
  label: string;
  /** One line under the pane title (Swift `SettingsCategory.subtitle`). */
  description: string;
  /** Phosphor stand-in for Swift `systemImage`. */
  glyph: string;
  searchTerms: readonly string[];
}

export const SETTINGS_NAV: readonly SettingsCategoryEntry[] = [
  {
    id: "providers",
    label: uiText("settings.categories.providers.label"),
    description: uiText("settings.categories.providers.description"),
    glyph: "globe",
    searchTerms: [
      "provider",
      "api key",
      "credentials",
      "endpoint",
      "lm studio",
      "ollama",
      "llama.cpp",
      "openrouter",
      "anthropic",
      "openai",
      "gemini",
      "default model",
      "custom"
    ]
  },
  {
    id: "personalization",
    label: uiText("settings.categories.personalization.label"),
    description: uiText("settings.categories.personalization.description"),
    glyph: "user",
    searchTerms: [
      "personalization",
      "answer",
      "length",
      "tone",
      "style",
      "emoji",
      "about me",
      "instructions",
      "custom instructions"
    ]
  },
  {
    id: "skills",
    label: uiText("settings.categories.skills.label"),
    description: uiText("settings.categories.skills.description"),
    glyph: "book-open",
    searchTerms: ["skill", "skills", "instructions", "scripts"]
  },
  {
    id: "connectors",
    label: uiText("settings.categories.connectors.label"),
    description: uiText("settings.categories.connectors.description"),
    glyph: "plug",
    searchTerms: ["mcp", "server", "connection", "connector", "tools", "integration"]
  },
  {
    id: "memory",
    label: uiText("settings.categories.memory.label"),
    description: uiText("settings.categories.memory.description"),
    glyph: "brain",
    searchTerms: ["memory", "remember", "memories", "index", "search", "documents", "knowledge"]
  },
  {
    id: "context",
    label: uiText("settings.categories.context.label"),
    description: uiText("settings.categories.context.description"),
    glyph: "article",
    searchTerms: [
      "context",
      "messages",
      "tokens",
      "safety buffer",
      "context window",
      "history",
      "auto-detect"
    ]
  },
  {
    id: "appearance",
    label: uiText("settings.categories.appearance.label"),
    description: uiText("settings.categories.appearance.description"),
    glyph: "paint-brush-broad",
    searchTerms: [
      "theme",
      "appearance",
      "dark",
      "light",
      "system",
      "font",
      "chat font",
      "token counts",
      "reveal",
      "typewriter",
      "display",
      "pet",
      "inspector"
    ]
  },
  {
    id: "chats",
    label: uiText("settings.categories.chats.label"),
    description: uiText("settings.categories.chats.description"),
    glyph: "chats",
    searchTerms: ["session", "auto save", "image", "attachment", "media", "upload"]
  },
  {
    id: "activeTools",
    label: uiText("settings.categories.activeTools.label"),
    description: uiText("settings.categories.activeTools.description"),
    glyph: "wrench",
    searchTerms: [
      "tools",
      "active tools",
      "tool schemas",
      "prompt size",
      "tokens",
      "deferred",
      "load"
    ]
  },
  {
    id: "webSearch",
    label: uiText("settings.categories.webSearch.label"),
    description: uiText("settings.categories.webSearch.description"),
    glyph: "magnifying-glass",
    searchTerms: ["web", "search", "exa", "brave", "searxng", "duckduckgo", "backend", "fetch"]
  },
  {
    id: "shell",
    label: uiText("settings.categories.shell.label"),
    description: uiText("settings.categories.shell.description"),
    glyph: "shield-check",
    searchTerms: [
      "shell",
      "allowlist",
      "command",
      "prefix",
      "npm",
      "git",
      "approve",
      "permission",
      "security",
      "sandbox",
      "hooks",
      "supply chain",
      "network",
      "docker"
    ]
  },
  {
    id: "voice",
    label: uiText("settings.categories.voice.label"),
    description: uiText("settings.categories.voice.description"),
    glyph: "speaker-high",
    searchTerms: ["voice", "talk mode", "microphone", "read aloud", "speech", "speed"]
  },
  {
    id: "languageServers",
    label: uiText("settings.categories.languageServers.label"),
    description: uiText("settings.categories.languageServers.description"),
    glyph: "code",
    searchTerms: [
      "lsp",
      "language server",
      "typescript",
      "tsserver",
      "pyright",
      "ruff",
      "rust-analyzer",
      "gopls",
      "references",
      "go to definition",
      "rename",
      "diagnostics",
      "intellisense"
    ]
  },
  {
    id: "dataImport",
    label: uiText("settings.categories.dataImport.label"),
    description: uiText("settings.categories.dataImport.description"),
    glyph: "download-simple",
    searchTerms: [
      "import",
      "chatgpt",
      "claude",
      "gemini",
      "copilot",
      "open webui",
      "librechat",
      "lm studio",
      "migrate",
      "move",
      "memories",
      "chats",
      "projects"
    ]
  },
  {
    id: "backup",
    label: uiText("settings.categories.backup.label"),
    description: uiText("settings.categories.backup.description"),
    glyph: "archive",
    searchTerms: ["backup", "export", "import", "zip", "restore", "rebuild index"]
  },
  {
    id: "companion",
    label: uiText("settings.categories.companion.label"),
    description: uiText("settings.categories.companion.description"),
    glyph: "device-mobile",
    searchTerms: ["ios", "companion", "iphone", "qr", "pairing", "port", "token"]
  },
  {
    id: "privacy",
    label: uiText("settings.categories.privacy.label"),
    description: uiText("settings.categories.privacy.description"),
    glyph: "hand-palm",
    searchTerms: [
      "privacy",
      "telemetry",
      "local",
      "keychain",
      "secrets",
      "data",
      "offline",
      "codegraph",
      "app management",
      "chrome",
      "playwright",
      "donsetch"
    ]
  },
  {
    id: "keyboard",
    label: uiText("settings.categories.keyboard.label"),
    description: uiText("settings.categories.keyboard.description"),
    glyph: "keyboard",
    searchTerms: [
      "keyboard",
      "shortcut",
      "hotkey",
      "keybinding",
      "command",
      "new chat",
      "settings",
      "composer",
      "inspector",
      "terminal"
    ]
  },
  {
    id: "advanced",
    label: uiText("settings.categories.advanced.label"),
    description: uiText("settings.categories.advanced.description"),
    glyph: "sliders-horizontal",
    searchTerms: [
      "reset",
      "defaults",
      "advanced",
      "caveman",
      "toon",
      "experimental",
      "timeout",
      "retry",
      "harness",
      "diagnostics",
      "export",
      "import",
      "reliability"
    ]
  }
];

/**
 * Categories this build can honestly serve. Voice has no controls without
 * dictation or read-aloud, so it disappears instead of rendering a dead pane.
 */
export function availableSettingsCategories(
  capabilities: Pick<ClientCapabilities, "dictation" | "readAloud">
): SettingsCategoryEntry[] {
  return SETTINGS_NAV.filter((entry) =>
    entry.id === "voice"
      ? capabilities.dictation.available || capabilities.readAloud.available
      : true
  );
}

/** Swift `SettingsCategory.matches(query:)` — title or any search term. */
export function settingsCategoryMatches(
  entry: Pick<SettingsCategoryEntry, "label" | "searchTerms">,
  query: string
): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) return true;
  if (entry.label.toLowerCase().includes(needle)) return true;
  return entry.searchTerms.some((term) => term.toLowerCase().includes(needle));
}

export function findSettingsNavEntry(id: string): SettingsCategoryEntry | null {
  return SETTINGS_NAV.find((entry) => entry.id === id) ?? null;
}
