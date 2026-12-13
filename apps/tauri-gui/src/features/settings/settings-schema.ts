/**
 * Data-driven settings sections for the Settings dialog (app-wide panes) and
 * the window's project group. Field keys map to runtime
 * `AppSettings` scalars; the runtime decides which slice is app-wide
 * (`global-provider-settings.ts`). Each control kind mirrors one Swift
 * `SettingsChrome.swift` helper (row toggle, toggle card, stepper, segmented,
 * bezel menu, picker, text field) so panes stay declarative — extend the
 * schema, not the renderer, when adding a scalar setting. `derived` items map
 * one visible choice onto several stored keys (Swift computed bindings).
 * Secret keys use the `secret` kind: they are written to the OS credential
 * store, never into the settings record.
 * Reference: `Settings/SettingsView+*.swift`.
 */

import type { CustomizePaneId } from "../../application/shell-modal.js";
import type { SettingsCategoryId } from "./settings-categories.js";
import { CUSTOMIZE_SCHEMA_PANES } from "./customize-schema.js";
import { opts } from "./schema-options.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SettingsOption {
  value: string;
  label: string;
  /** Phosphor glyph for bezel menus (Swift `icon(value)`). */
  glyph?: string;
}

export type StepperUnit = "plain" | "percent" | "k" | "seconds" | "mb";

export type SettingsControl =
  | { kind: "toggle" }
  /** Swift `SettingsToggleRow` with a plain-language description under the title. */
  | { kind: "toggleCard"; detail: string }
  | { kind: "stepper"; min: number; max: number; step?: number; unit?: StepperUnit }
  | { kind: "segmented"; options: readonly SettingsOption[] }
  | { kind: "menu"; options: readonly SettingsOption[] }
  | { kind: "picker"; options: readonly SettingsOption[] }
  /** `rowLabel` → Swift `settingsTextFieldRow`; otherwise a bare placeholder field. */
  | { kind: "text"; placeholder?: string; rowLabel?: boolean }
  | { kind: "secret"; placeholder: string; rowLabel?: boolean };

/** All clauses must hold. `truthy:false` means the key is falsy. */
export interface SettingsCondition {
  key: string;
  /**
   * `host`: read `key` from the facts the pane's host supplies (client state
   * such as `sharedChatSpace`), not from the settings record.
   */
  source?: "host";
  equals?: string | number | boolean;
  notEquals?: string | number | boolean;
  truthy?: boolean;
}

/** Swift `SettingsInfoButton` sections beside a row label. */
export interface SettingsInfo {
  title: string;
  sections: ReadonlyArray<{ title: string; body: string }>;
}

export interface SettingsField {
  type?: "field";
  key: string;
  label: string;
  /** Swift `.help` — rendered as a hover tooltip, never inline. */
  help?: string;
  info?: SettingsInfo;
  control: SettingsControl;
  visibleWhen?: readonly SettingsCondition[];
  disabledWhen?: readonly SettingsCondition[];
  /** Disabled when any one clause holds (Swift `isEnabled: a && b`). */
  disabledWhenAny?: readonly SettingsCondition[];
}

/** One visible choice over several stored keys (Swift computed `Binding`). */
export interface SettingsDerivedChoice {
  type: "derived";
  id: string;
  label: string;
  control: { kind: "menu" | "segmented"; options: readonly SettingsOption[] };
  read: (settings: Record<string, unknown>) => string;
  /** The row's description for the value picked now (Swift `searchEngineDetail`). */
  detailFor?: (value: string) => string | undefined;
  /** Patch applied to the record when the user picks `value`. */
  write: (settings: Record<string, unknown>, value: string) => Record<string, unknown>;
}

export type SettingsItem =
  | SettingsField
  | SettingsDerivedChoice
  | {
      type: "note";
      text: string;
      visibleWhen?: readonly SettingsCondition[];
      /** Trailing accent link (Swift note + `Button` in one `HStack`). */
      link?: { label: string; target: SettingsDeepLinkTarget };
    }
  | { type: "deeplink"; label: string; glyph: string; target: SettingsDeepLinkTarget }
  | { type: "divider" }
  /** Swift `LazyVGrid` of toggle cards (two flexible columns). */
  | { type: "cardGrid"; items: readonly SettingsField[] }
  | { type: "slot"; id: string; visibleWhen?: readonly SettingsCondition[] };

/** A Settings category a link opens (from an app page or from a project pane). */
export type SettingsDeepLinkTarget = "providers" | "advanced" | "skills" | "connectors";

export interface SettingsCardSchema {
  id: string;
  title: string;
  subtitle?: string;
  items: readonly SettingsItem[];
  /** Swift `.disabled(…).opacity(0.55)` on the whole section. */
  disabledWhen?: readonly SettingsCondition[];
}

/** Items without a section header (project panes above a resource list). */
export interface SettingsBareGroup {
  bare: string;
  items: readonly SettingsItem[];
}

/** A pane renders schema sections, bare groups and caller-owned slots in order. */
export type SettingsCardEntry = SettingsCardSchema | SettingsBareGroup | { slot: string };

export type SettingsSchemaId = SettingsCategoryId | CustomizePaneId;

export interface SettingsCategorySchema {
  id: SettingsSchemaId;
  cards: readonly SettingsCardEntry[];
}

const str = (settings: Record<string, unknown>, key: string): string =>
  typeof settings[key] === "string" ? (settings[key] as string).trim() : "";

/** Swift `searchEngineBinding`: built-in runs first, then Exa, else the backend. */
export const SEARCH_ENGINE_CHOICE: SettingsDerivedChoice = {
  type: "derived",
  id: "searchEngine",
  label: uiText("settings.schema.search.label"),
  control: {
    kind: "menu",
    options: opts(
      ["builtin", uiText("settings.schema.search.builtin"), "magic-wand"],
      ["exa", "Exa", "brain"],
      ["duckduckgo", "DuckDuckGo", "globe"],
      ["brave", "Brave Search", "shield"],
      ["searxng", "SearXNG", "hard-drives"]
    )
  },
  read: (settings) => {
    if (settings.donsetchSearch === true) return "builtin";
    if (settings.exaEnabled === true) return "exa";
    return str(settings, "searchBackend") || "duckduckgo";
  },
  detailFor: (value) => {
    if (value === "builtin") return uiText("settings.schema.web.noteBuiltin");
    if (value === "exa") return uiText("settings.schema.web.noteExa");
    return value === "brave" || value === "searxng"
      ? undefined
      : uiText("settings.schema.web.noteDuckDuckGo");
  },
  write: (_settings, value) => ({
    donsetchSearch: value === "builtin",
    exaEnabled: value === "exa",
    ...(["duckduckgo", "brave", "searxng"].includes(value) ? { searchBackend: value } : {})
  })
};

const engine = {
  exa: [
    { key: "donsetchSearch", truthy: false },
    { key: "exaEnabled", truthy: true }
  ],
  backend: (name: string): SettingsCondition[] => [
    { key: "donsetchSearch", truthy: false },
    { key: "exaEnabled", truthy: false },
    { key: "searchBackend", equals: name }
  ]
} as const;

/** App-wide Settings panes (Swift `SettingsView+*.swift`). */
const SETTINGS_PANES: readonly SettingsCategorySchema[] = [
  {
    id: "context",
    cards: [
      {
        id: "context",
        title: uiText("settings.schema.context.title"),
        items: [
          {
            key: "autoDetectContextLength",
            label: uiText("settings.schema.context.autoDetect"),
            help: uiText("settings.schema.context.autoDetectHelp"),
            control: { kind: "toggle" }
          },
          {
            key: "maxContextTokens",
            label: uiText("settings.schema.context.size"),
            control: { kind: "stepper", min: 32_768, max: 262_144, step: 8_192, unit: "k" },
            disabledWhen: [{ key: "autoDetectContextLength", truthy: true }]
          },
          {
            key: "safetyBufferPercent",
            label: uiText("settings.schema.context.buffer"),
            help: uiText("settings.schema.context.noteSummarize"),
            control: { kind: "stepper", min: 5, max: 30, step: 5, unit: "percent" }
          },
          { type: "note", text: uiText("settings.schema.context.noteComposer") }
        ]
      }
    ]
  },
  {
    id: "chats",
    cards: [
      {
        id: "chats",
        title: uiText("settings.schema.chats.title"),
        items: [
          { type: "slot", id: "chatFolder" },
          { type: "note", text: uiText("settings.schema.chats.noteRestart") },
          {
            key: "maxImageSizeMb",
            label: uiText("settings.schema.chats.largestImage"),
            help: uiText("settings.schema.chats.noteScale"),
            control: { kind: "stepper", min: 1, max: 20, unit: "mb" }
          },
          {
            key: "notificationLevel",
            label: uiText("settings.schema.chats.notifications"),
            help: uiText("settings.schema.chats.notificationsHelp"),
            control: {
              kind: "segmented",
              options: opts(
                ["off", uiText("settings.common.off")],
                ["important", uiText("settings.schema.chats.important")],
                ["all", uiText("settings.schema.chats.all")]
              )
            }
          },
          { type: "slot", id: "autostart" },
          {
            key: "designEverywhere",
            label: uiText("settings.schema.chats.designEverywhere"),
            control: {
              kind: "toggleCard",
              detail: uiText("settings.schema.chats.designEverywhereDetail")
            }
          },
          { type: "slot", id: "defaultDesignSystem" }
        ]
      },
      {
        id: "office-rendering",
        title: uiText("settings.schema.office.title"),
        subtitle: uiText("settings.schema.office.subtitle"),
        items: [{ type: "slot", id: "officePack" }]
      }
    ]
  },
  {
    id: "webSearch",
    cards: [
      {
        id: "web-search",
        title: uiText("settings.schema.web.title"),
        items: [
          SEARCH_ENGINE_CHOICE,
          {
            key: "exaApiKey",
            label: uiText("settings.schema.web.apiKey"),
            control: {
              kind: "secret",
              placeholder: uiText("settings.schema.web.optional"),
              rowLabel: true
            },
            visibleWhen: engine.exa
          },
          {
            key: "braveApiKey",
            label: uiText("settings.schema.web.apiKey"),
            control: {
              kind: "secret",
              placeholder: uiText("settings.schema.web.braveKeyPlaceholder"),
              rowLabel: true
            },
            visibleWhen: engine.backend("brave")
          },
          {
            key: "searxngBaseUrl",
            label: uiText("settings.schema.web.serverUrl"),
            control: { kind: "text", rowLabel: true, placeholder: "https://searx.example.org" },
            visibleWhen: engine.backend("searxng")
          }
        ]
      },
      {
        id: "reading-pages",
        title: uiText("settings.schema.reading.title"),
        subtitle: uiText("settings.schema.reading.subtitle"),
        items: [
          {
            key: "webFetchEngine",
            label: uiText("settings.schema.reading.openPages"),
            control: {
              kind: "menu",
              options: opts(
                ["auto", uiText("settings.schema.reading.auto"), "magic-wand"],
                ["donsetch-first", uiText("settings.schema.reading.alwaysBuiltin"), "lightning"],
                ["donsetch", uiText("settings.schema.reading.builtinWhenNeeded"), "lightning"],
                ["crawl4ai", uiText("settings.schema.reading.crawl4ai"), "hourglass"],
                ["static", uiText("settings.schema.reading.never"), "file-text"]
              )
            }
          }
        ]
      },
      {
        id: "browser-pane",
        title: uiText("settings.schema.browserPane.title"),
        items: [
          {
            key: "browserDeveloperMode",
            label: uiText("settings.schema.browserPane.developerMode"),
            control: {
              kind: "toggleCard",
              detail: uiText("settings.schema.browserPane.developerModeDetail")
            }
          },
          {
            key: "browserSearchEngine",
            label: uiText("settings.schema.browserPane.searchEngine"),
            help: uiText("settings.schema.browserPane.searchEngineHelp"),
            control: {
              kind: "menu",
              options: opts(
                ["duckduckgo", "DuckDuckGo", "magnifying-glass"],
                ["google", "Google", "magnifying-glass"],
                ["bing", "Bing", "magnifying-glass"],
                ["brave", "Brave Search", "magnifying-glass"],
                ["ecosia", "Ecosia", "magnifying-glass"],
                ["startpage", "Startpage", "magnifying-glass"],
                ["qwant", "Qwant", "magnifying-glass"],
                ["kagi", "Kagi", "magnifying-glass"],
                ["yahoo", "Yahoo", "magnifying-glass"],
                ["yandex", "Yandex", "magnifying-glass"],
                ["baidu", "Baidu", "magnifying-glass"],
                ["mojeek", "Mojeek", "magnifying-glass"],
                [
                  "custom",
                  uiText("settings.schema.browserPane.searchEngineCustom"),
                  "sliders-horizontal"
                ]
              )
            }
          },
          {
            key: "browserSearchEngineCustomUrl",
            label: uiText("settings.schema.browserPane.searchUrl"),
            control: {
              kind: "text",
              rowLabel: true,
              placeholder: "https://example.com/search?q=%s"
            },
            visibleWhen: [{ key: "browserSearchEngine", equals: "custom" }]
          },
          {
            type: "note",
            text: uiText("settings.schema.browserPane.searchUrlNote"),
            visibleWhen: [{ key: "browserSearchEngine", equals: "custom" }]
          }
        ]
      }
    ]
  },
  {
    id: "shell",
    cards: [{ slot: "allowedCommands" }, { slot: "permissionRules" }]
  },
  {
    id: "advanced",
    cards: [
      {
        id: "connection",
        title: uiText("settings.schema.connection.title"),
        subtitle: uiText("settings.schema.connection.subtitle"),
        items: [
          {
            key: "requestTimeoutMs",
            label: uiText("settings.schema.connection.timeout"),
            control: { kind: "stepper", min: 30_000, max: 1_200_000, step: 30_000, unit: "seconds" }
          },
          {
            key: "maxRetries",
            label: uiText("settings.schema.connection.retries"),
            control: { kind: "stepper", min: 0, max: 5 }
          }
        ]
      },
      { slot: "welcome" },
      {
        id: "on-device-models",
        title: uiText("settings.schema.onDevice.title"),
        subtitle: uiText("settings.schema.onDevice.subtitle"),
        items: [
          {
            key: "semanticMemoryEnabled",
            label: uiText("settings.schema.onDevice.semantic"),
            control: {
              kind: "toggleCard",
              detail: uiText("settings.schema.onDevice.semanticDetail")
            }
          }
        ]
      },
      {
        id: "save-tokens",
        title: uiText("settings.schema.saveTokens.title"),
        subtitle: uiText("settings.schema.saveTokens.subtitle"),
        items: [
          {
            key: "cavemanLevel",
            label: uiText("settings.schema.saveTokens.terse"),
            info: {
              title: uiText("settings.schema.saveTokens.terseInfo"),
              sections: [
                {
                  title: uiText("settings.schema.saveTokens.lite"),
                  body: uiText("settings.schema.saveTokens.liteBody")
                },
                {
                  title: uiText("settings.schema.saveTokens.full"),
                  body: uiText("settings.schema.saveTokens.fullBody")
                },
                {
                  title: uiText("settings.schema.saveTokens.ultra"),
                  body: uiText("settings.schema.saveTokens.ultraBody")
                }
              ]
            },
            control: {
              kind: "segmented",
              options: opts(
                ["off", uiText("settings.common.off")],
                ["lite", uiText("settings.schema.saveTokens.lite")],
                ["full", uiText("settings.schema.saveTokens.full")],
                ["ultra", uiText("settings.schema.saveTokens.ultra")]
              )
            }
          },
          {
            key: "toonOutput",
            label: uiText("settings.schema.saveTokens.compact"),
            info: {
              title: uiText("settings.schema.saveTokens.compactInfo"),
              sections: [
                {
                  title: uiText("settings.schema.saveTokens.whatItDoes"),
                  body: uiText("settings.schema.saveTokens.compactBody")
                }
              ]
            },
            control: {
              kind: "segmented",
              options: opts(
                ["off", uiText("settings.common.off")],
                ["on", uiText("settings.common.on")]
              )
            }
          },
          {
            key: "toonDelimiter",
            label: uiText("settings.schema.saveTokens.separator"),
            control: {
              kind: "segmented",
              options: opts(
                ["comma", uiText("settings.schema.saveTokens.comma")],
                ["tab", uiText("settings.schema.saveTokens.tab")],
                ["pipe", uiText("settings.schema.saveTokens.pipe")]
              )
            },
            visibleWhen: [{ key: "toonOutput", equals: "on" }]
          }
        ]
      },
      // The collapsed developer counters, then the file and the danger zone last.
      { slot: "settingsFile" },
      { slot: "developers" },
      { slot: "about" }
    ]
  }
];

export const SETTINGS_SCHEMA: readonly SettingsCategorySchema[] = [
  ...SETTINGS_PANES,
  ...CUSTOMIZE_SCHEMA_PANES
];

export function findSettingsSchema(id: string): SettingsCategorySchema | null {
  return SETTINGS_SCHEMA.find((category) => category.id === id) ?? null;
}

export function isSettingsField(item: SettingsItem): item is SettingsField {
  return item.type === undefined || item.type === "field";
}

/** Every stored field a pane renders, including toggle cards in grids. */
export function schemaFields(schema: SettingsCategorySchema): SettingsField[] {
  const fields: SettingsField[] = [];
  for (const entry of schema.cards) {
    if ("slot" in entry) continue;
    for (const item of entry.items) {
      if (isSettingsField(item)) fields.push(item);
      else if (item.type === "cardGrid") fields.push(...item.items);
    }
  }
  return fields;
}

function clauseHolds(
  clause: SettingsCondition,
  settings: Record<string, unknown>,
  facts: Record<string, unknown>
): boolean {
  const value = clause.source === "host" ? facts[clause.key] : settings[clause.key];
  if (clause.equals !== undefined && value !== clause.equals) return false;
  if (clause.notEquals !== undefined && value === clause.notEquals) return false;
  if (clause.truthy !== undefined && Boolean(value) !== clause.truthy) return false;
  return true;
}

/** Every clause must hold against the live settings record (and host facts). */
export function conditionsHold(
  conditions: readonly SettingsCondition[] | undefined,
  settings: Record<string, unknown>,
  facts: Record<string, unknown> = {}
): boolean {
  if (!conditions) return true;
  return conditions.every((clause) => clauseHolds(clause, settings, facts));
}

/** At least one clause holds; an absent or empty list never does. */
export function anyConditionHolds(
  conditions: readonly SettingsCondition[] | undefined,
  settings: Record<string, unknown>,
  facts: Record<string, unknown> = {}
): boolean {
  if (!conditions) return false;
  return conditions.some((clause) => clauseHolds(clause, settings, facts));
}

/** Swift stepper `format:` closures. */
export function formatStepperValue(value: number, unit: StepperUnit = "plain"): string {
  switch (unit) {
    case "percent":
      return `${value}%`;
    case "k":
      return `${Math.floor(value / 1024)}k`;
    case "seconds":
      return `${Math.floor(value / 1000)}s`;
    case "mb":
      return `${value} MB`;
    default:
      return String(value);
  }
}

/** Coerce a control's raw input into the AppSettings scalar type. */
export function coerceFieldValue(field: SettingsField, value: unknown): string | number | boolean {
  switch (field.control.kind) {
    case "toggle":
    case "toggleCard":
      return value === true;
    case "stepper": {
      const numeric = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(numeric)) return field.control.min;
      return Math.min(field.control.max, Math.max(field.control.min, numeric));
    }
    case "segmented":
    case "menu":
    case "picker":
      return typeof value === "string" ? value : (field.control.options[0]?.value ?? "");
    case "text":
    case "secret":
      return typeof value === "string" ? value : "";
  }
}

/** Apply one field change to the settings record (pure). */
export function applySettingsField(
  settings: Record<string, unknown>,
  field: SettingsField,
  value: unknown
): Record<string, unknown> {
  return { ...settings, [field.key]: coerceFieldValue(field, value) };
}
