/**
 * Config key NAMES for the Context Bridge — never the values.
 *
 * A model that edits a config file from lossy post-compaction memory duplicates
 * keys it forgot. The names tell it the keys exist; values live on disk and are
 * one re-read away (carrying them could re-expose secrets the provider gate
 * masked). The format comes from the file path (extension or well-known name),
 * the key syntax from the format — no natural-language tables.
 */

import { graphemeCutIndex } from "../../utils/text-segmentation.js";

type ConfigKeyFormat = "assign" | "yaml" | "json";

const ASSIGN_EXTENSIONS = new Set([
  "env",
  "ini",
  "cfg",
  "conf",
  "properties",
  "toml",
  "npmrc",
  "editorconfig",
  "gitconfig"
]);
const YAML_EXTENSIONS = new Set(["yaml", "yml"]);
const JSON_EXTENSIONS = new Set(["json", "jsonc", "json5"]);
const KNOWN_ASSIGN_BASENAMES = new Set(["pipfile"]);

/** Optional line-number gutter a numbered file read puts before each line. */
const GUTTER = String.raw`(?:\d+\s*[→|\t]\s?)?`;
const KEY = String.raw`([A-Za-z_][\w.-]{1,63})`;

const KEY_PATTERNS: Record<ConfigKeyFormat, RegExp> = {
  assign: new RegExp(String.raw`^\s*${GUTTER}(?:export\s+)?${KEY}\s*=`, "gm"),
  yaml: new RegExp(String.raw`^\s*${GUTTER}(?:-\s+)?${KEY}\s*:(?=\s|$)`, "gm"),
  json: new RegExp(String.raw`"${KEY}"\s*:`, "g")
};

/** UPPER_SNAKE `NAME=` keys: shell, env and CI text that names no file. */
const ENV_NAME_RE = /\b([A-Z][A-Z0-9_]{2,39})=/g;

const MAX_SCANNED_CHARS = 64_000; // @provenance cap
const MAX_NAMES_PER_SOURCE = 60; // @provenance cap
export const MAX_CONFIG_KEY_NAMES = 30; // @provenance cap

/** Rendered once in Critical Context; read back on the next compaction. */
const BULLET_PREFIX = "Config keys in play:";
const BULLET_SUFFIX =
  "values live in the workspace files; re-read a config file before editing it.";
const BULLET_SEPARATOR = " — ";

export function configKeyFormatOfPath(filePath: string | undefined): ConfigKeyFormat | undefined {
  if (!filePath) return undefined;
  const base = (filePath.split(/[\\/]/).pop() ?? "").toLowerCase();
  const dot = base.lastIndexOf(".");
  const extension = dot >= 0 ? base.slice(dot + 1) : base;
  if (base.startsWith(".env") || KNOWN_ASSIGN_BASENAMES.has(base)) return "assign";
  if (ASSIGN_EXTENSIONS.has(extension)) return "assign";
  if (YAML_EXTENSIONS.has(extension)) return "yaml";
  if (JSON_EXTENSIONS.has(extension)) return "json";
  return undefined;
}

/**
 * Key names of `text` in source order: the syntax of the file's format when the
 * path names a config file, plus UPPER_SNAKE `NAME=` keys in any text.
 */
export function extractConfigKeyNames(text: string, filePath?: string): string[] {
  const scanned = text.slice(0, graphemeCutIndex(text, MAX_SCANNED_CHARS));
  const format = configKeyFormatOfPath(filePath);
  const names: string[] = [];
  for (const pattern of format ? [KEY_PATTERNS[format], ENV_NAME_RE] : [ENV_NAME_RE]) {
    for (const match of scanned.matchAll(pattern)) {
      if (match[1]) names.push(match[1]);
      if (names.length >= MAX_NAMES_PER_SOURCE) return names;
    }
  }
  return names;
}

/** The single Critical Context entry that carries the names. */
export function renderConfigKeysBullet(names: readonly string[]): string {
  return `${BULLET_PREFIX} ${names.join(", ")}${BULLET_SEPARATOR}${BULLET_SUFFIX}`;
}

export function isConfigKeysBullet(line: string): boolean {
  return line.includes(BULLET_PREFIX);
}

/** Names carried by every rendered bullet in an earlier bridge document. */
export function parseConfigKeysBullets(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split("\n")) {
    const start = line.indexOf(BULLET_PREFIX);
    if (start < 0) continue;
    const list = line.slice(start + BULLET_PREFIX.length).split(BULLET_SEPARATOR)[0] ?? "";
    for (const name of list.split(",")) {
      const trimmed = name.trim();
      if (/^[\w.-]{2,64}$/.test(trimmed)) names.push(trimmed);
    }
  }
  return names;
}
