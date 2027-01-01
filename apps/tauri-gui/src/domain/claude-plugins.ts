/**
 * Claude Code plugins and their marketplaces as the runtime describes them (Swift
 * `MokunModels+ClaudePlugins`), and which rows the Plugins page shows for what is in its field.
 */

import { formatLocale } from "./ui-locale.js";
import { uiText } from "../i18n/ui-text.js";
import { isRecord } from "./is-record.js";

export const PLUGIN_KINDS = ["skill", "command", "agent", "mcp", "hook"] as const;
export type PluginKind = (typeof PLUGIN_KINDS)[number];

export interface PluginPart {
  kind: PluginKind;
  name: string;
}

/** Which plugin: an address, or an entry of a marketplace. */
export interface PluginRequest {
  url: string;
  marketplace?: string;
  plugin?: string;
}

interface PluginSource {
  /** `owner/repo`, with the folder when the plugin is not at the top. */
  place: string;
  commit: string;
  request: PluginRequest;
}

export interface PluginChanges {
  added: PluginPart[];
  changed: PluginPart[];
  removed: PluginPart[];
  hooksChanged: boolean;
}

export interface PluginPreview {
  name: string;
  version?: string;
  description?: string;
  digest: string;
  source: PluginSource;
  /** Parts Mokun knows; a plugin may bring others. */
  parts: PluginPart[];
  hooks: Array<{ event: string; command: string }>;
  warnings: Array<{ code: string; subject: string }>;
  existing?: {
    version?: string;
    sameSource: boolean;
    unchanged: boolean;
    hooksAllowed: boolean;
    changes?: PluginChanges;
  };
}

/** A plugin a marketplace or an address offers. */
export interface PluginOffer {
  name: string;
  displayName?: string;
  description?: string;
  category?: string;
  /** Absent when it is not on GitHub: only Claude Code can install it. */
  url?: string;
}

/** The plugins of one address, to pick from. */
export interface PluginChoice {
  repo: string;
  url: string;
  /** Set when the address is a marketplace. */
  marketplace?: string;
  plugins: PluginOffer[];
}

export type PluginAnswer = { preview: PluginPreview } | { choice: PluginChoice };

export interface Marketplace {
  name: string;
  /** Added in Mokun, so removable here; the others belong to Claude Code. */
  own: boolean;
  repo?: string;
  plugins: PluginOffer[];
}

export interface MarketplaceList {
  marketplaces: Marketplace[];
  suggested: Array<{ name: string; owner: string; url: string }>;
}

export interface InstalledPlugin {
  name: string;
  version?: string;
  source: PluginSource;
  /** False while Claude Code's own copy is used. */
  active: boolean;
  hasHooks: boolean;
  hooksAllowed: boolean;
}

export interface InstalledPlugins {
  plugins: InstalledPlugin[];
  claudeCode: Array<{ name: string; marketplace: string; version?: string }>;
}

export interface PluginUpdates {
  /** Plugin name → its new version, empty when it names none. */
  updates: ReadonlyMap<string, string>;
  failed: string[];
  /** The check put marketplaces on the list that were not there before. */
  hasNewMarketplaces: boolean;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const records = (value: unknown): Record<string, unknown>[] =>
  (Array.isArray(value) ? value : []).filter(isRecord);
const named = (value: unknown) => records(value).filter((entry) => text(entry.name) !== "");

/** The fields of `keys` that hold a text. */
function texts<K extends string>(record: unknown, ...keys: K[]): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const key of keys) {
    const value = isRecord(record) ? text(record[key]) : "";
    if (value) out[key] = value;
  }
  return out;
}

function readParts(value: unknown): PluginPart[] {
  return named(value).flatMap((entry) => {
    const kind = PLUGIN_KINDS.find((known) => known === entry.kind);
    return kind ? [{ kind, name: text(entry.name) }] : [];
  });
}

function readSource(value: unknown): PluginSource {
  const source = isRecord(value) ? value : {};
  const dir = text(source.dir);
  return {
    place: `${text(source.owner)}/${text(source.repo)}${dir ? `/${dir}` : ""}`,
    commit: text(source.commit).slice(0, 7) || text(source.ref),
    request: { url: text(source.url), ...texts(source, "marketplace", "plugin") }
  };
}

function readExisting(value: unknown): PluginPreview["existing"] {
  if (!isRecord(value)) return undefined;
  const changes = isRecord(value.changes) ? value.changes : undefined;
  return {
    ...texts(value, "version"),
    sameSource: value.sameSource === true,
    unchanged: value.unchanged === true,
    hooksAllowed: value.hooksAllowed === true,
    ...(changes
      ? {
          changes: {
            added: readParts(changes.added),
            changed: readParts(changes.changed),
            removed: readParts(changes.removed),
            hooksChanged: changes.hooksChanged !== false
          }
        }
      : {})
  };
}

function readPreview(value: unknown): PluginPreview | null {
  if (!isRecord(value) || !text(value.name) || !text(value.digest)) return null;
  const existing = readExisting(value.existing);
  return {
    name: text(value.name),
    digest: text(value.digest),
    ...texts(value, "version", "description"),
    source: readSource(value.source),
    parts: readParts(value.components),
    hooks: records(value.hooks).map((hook) => ({
      event: text(hook.event),
      command: text(hook.command)
    })),
    warnings: records(value.warnings).map((warning) => ({
      code: text(warning.code),
      subject: text(warning.subject)
    })),
    ...(existing ? { existing } : {})
  };
}

const readOffers = (value: unknown): PluginOffer[] =>
  named(value).map((entry) => ({
    name: text(entry.name),
    ...texts(entry, "displayName", "description", "category", "url")
  }));

export function readPluginAnswer(raw: unknown): PluginAnswer | null {
  if (!isRecord(raw)) return null;
  if (isRecord(raw.choice)) {
    const { choice } = raw;
    return {
      choice: {
        repo: text(choice.repo),
        url: text(choice.url),
        ...texts(choice, "marketplace"),
        plugins: readOffers(choice.plugins)
      }
    };
  }
  const preview = readPreview(raw.preview);
  return preview ? { preview } : null;
}

export function readInstalledPlugins(raw: unknown): InstalledPlugins {
  const record = isRecord(raw) ? raw : {};
  return {
    plugins: named(record.plugins).map((entry) => ({
      name: text(entry.name),
      ...texts(entry, "version"),
      source: readSource(entry.source),
      active: entry.active !== false,
      hasHooks: entry.hasHooks === true,
      hooksAllowed: entry.hooksAllowed === true
    })),
    claudeCode: named(record.claudeCode).map((entry) => ({
      name: text(entry.name),
      marketplace: text(entry.marketplace),
      ...texts(entry, "version")
    }))
  };
}

export function readMarketplaces(raw: unknown): MarketplaceList {
  const record = isRecord(raw) ? raw : {};
  return {
    marketplaces: named(record.marketplaces).map((entry) => ({
      name: text(entry.name),
      own: entry.origin === "mokun",
      ...texts(entry, "repo"),
      plugins: readOffers(entry.plugins)
    })),
    suggested: named(record.suggested).map((entry) => ({
      name: text(entry.name),
      owner: text(entry.owner),
      url: text(entry.url)
    }))
  };
}

export function readPluginUpdates(raw: unknown): PluginUpdates {
  const record = isRecord(raw) ? raw : {};
  return {
    updates: new Map(named(record.updates).map((entry) => [text(entry.name), text(entry.version)])),
    failed: named(record.failed).map((entry) => text(entry.name)),
    hasNewMarketplaces: Array.isArray(record.newMarketplaces) && record.newMarketplaces.length > 0
  };
}

/** The installed version this preview would replace. */
export function replacedVersion(preview: PluginPreview): PluginPreview["existing"] {
  const { existing } = preview;
  return existing?.sameSource && !existing.unchanged ? existing : undefined;
}

/** Hooks the user allowed stay allowed while neither they nor what they run changed. */
export function keepsHooksAllowed(preview: PluginPreview): boolean {
  const before = replacedVersion(preview);
  return before?.hooksAllowed === true && before.changes?.hooksChanged === false;
}

/** What the warnings of `code` are about, each once. */
export function warningSubjects(preview: PluginPreview, code: string): string[] {
  const subjects = preview.warnings.filter((warning) => warning.code === code);
  return [...new Set(subjects.map(({ subject }) => subject).filter(Boolean))];
}

export const warns = (preview: PluginPreview, code: string): boolean =>
  preview.warnings.some((warning) => warning.code === code);

/** Why it cannot be installed; null when it can. */
export function pluginObstacle(preview: PluginPreview): string | null {
  if (preview.existing?.sameSource === false) return uiText("skills.plugins.otherSource");
  if (warns(preview, "symlink_escape")) return uiText("skills.plugins.linksOutside");
  return preview.parts.length === 0 ? uiText("skills.plugins.nothingWorks") : null;
}

/** The first names, and how many more there are. */
export function shortNameList(names: readonly string[]): string {
  const shown = 3; // the rest of a long list says less than its length
  if (names.length <= shown + 1) {
    return new Intl.ListFormat(formatLocale, { type: "conjunction" }).format(names);
  }
  return uiText("skills.plugins.more", {
    names: names.slice(0, shown).join(", "),
    count: names.length - shown
  });
}

/** What there is of both, with a dot between. */
export const dotted = (...parts: Array<string | undefined>): string =>
  parts.filter(Boolean).join(" · ");

/** `owner/repository` or a link to it; no plugin name has a slash. */
export const isPluginAddress = (query: string): boolean =>
  query.includes("/") && !/\s/u.test(query);

/** A row of the offers, with what it takes to open it. */
export interface OfferRow {
  offer: PluginOffer;
  /** Null when only Claude Code can install it. */
  request: PluginRequest | null;
  /** Named while the rows of several marketplaces stand together. */
  marketplace?: string;
}

export function choiceRows({ marketplace, plugins, url }: PluginChoice): OfferRow[] {
  return plugins.map((offer) => ({
    offer,
    request: {
      url: offer.url ?? url,
      ...(marketplace ? { marketplace, plugin: offer.name } : {})
    }
  }));
}

/** The plugins of `shown` (all when null) that hold every word of `query`, by name first. */
export function offerRows(
  marketplaces: readonly Marketplace[],
  shown: string | null,
  query: string
): OfferRow[] {
  const sources = marketplaces.filter(({ name }) => shown === null || name === shown);
  const words = query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const holds = (value: string): boolean => {
    const lower = value.toLocaleLowerCase();
    return words.every((word) => lower.includes(word));
  };
  const rows = sources.flatMap((source) =>
    source.plugins
      .filter((offer) =>
        holds([offer.name, offer.displayName, offer.category, offer.description].join("\n"))
      )
      .map((offer): OfferRow => ({
        offer,
        request: offer.url
          ? { url: offer.url, marketplace: source.name, plugin: offer.name }
          : null,
        ...(sources.length > 1 ? { marketplace: source.name } : {})
      }))
  );
  if (words.length === 0) return rows;
  const byName = ({ offer }: OfferRow): boolean => holds(offer.displayName ?? offer.name);
  return [...rows.filter(byName), ...rows.filter((row) => !byName(row))];
}
