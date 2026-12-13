import { asRecord } from "../../utils/unknown-record.js";
import type { PlannedToken } from "./token-plan.js";
import { cssPx } from "./tokens.js";
import { tokenKey } from "./view-context.js";

/**
 * The planned native tokens as the design system's token files: `tokens.json`
 * in the list shape the reader already prints (one document with the web
 * client's tokens when the repo has them, a shared token written once) and
 * `tokens.css`, the stylesheet pages link. The family of a length comes from
 * what the components use it for, as the web reader does from its CSS rules.
 */

/** Usage groups whose values are lengths in px. */
const DIMENSION_GROUPS = new Set(["corner radius", "spacing", "size", "type", "border", "shadow"]);

type Usage = ReadonlyMap<string, ReadonlyMap<string, number>>;

interface Entry {
  name: string;
  value: string | { light: string; dark: string };
  usage: string;
}

export interface TokensDocument {
  json: Record<string, unknown>;
  css: string;
  count: number;
}

function topGroup(token: PlannedToken, usage: Usage): string | undefined {
  const groups = [...(usage.get(tokenKey(token.token)) ?? [])].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  );
  return groups[0]?.[0];
}

/** A number used as a length is a length in px; a color or a number nothing uses as one stays what it was declared as. */
export function finalValue(token: PlannedToken, usage: Usage): { family: string; value: string } {
  const { kind, value } = token.token;
  if (kind === "color") return { family: "color", value };
  const group = topGroup(token, usage);
  const dimension = kind === "length" || (group !== undefined && DIMENSION_GROUPS.has(group));
  const text = dimension && kind === "number" ? cssPx(Number(value)) : value;
  if (!dimension) return { family: "other", value: text };
  return {
    family: group === "corner radius" ? "radius" : group === "spacing" ? "spacing" : "size",
    value: text
  };
}

function usageText(token: PlannedToken, usage: Usage): string {
  const groups = [...(usage.get(tokenKey(token.token)) ?? [])]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([group, count]) => `${group} ×${count}`);
  const where = `${token.token.owner}.${token.token.name} in ${token.token.file}`;
  const used =
    groups.length > 0 ? `used for ${groups.join(", ")}` : "declared, not used by a component read";
  const web =
    token.status === "shared" && token.web
      ? `; same value as web ${token.web.name}`
      : token.status === "differs" && token.web
        ? `; differs from web ${token.web.name} (${token.web.value})`
        : "";
  return `${used}; ${where}${web}`;
}

function entryOf(token: PlannedToken, usage: Usage): { family: string; entry: Entry } {
  const { family, value } = finalValue(token, usage);
  const dark = token.token.dark;
  return {
    family,
    entry: {
      name: token.cssName,
      value: dark ? { light: value, dark } : value,
      usage: usageText(token, usage)
    }
  };
}

const NATIVE_THEMES = [
  { id: "light", name: "Light" },
  { id: "dark", name: "Dark" }
];

/** `tokens.css`: light values on `:root`, dark ones for the dark scheme and for `data-theme="dark"`. */
function stylesheet(tokens: readonly PlannedToken[], usage: Usage): string {
  const light: string[] = [];
  const dark: string[] = [];
  for (const token of tokens) {
    const { value } = finalValue(token, usage);
    light.push(`  ${token.cssName}: ${value};`);
    if (token.token.dark) dark.push(`  ${token.cssName}: ${token.token.dark};`);
  }
  const blocks = [`:root {\n${light.join("\n")}\n}`];
  if (dark.length > 0) {
    blocks.push(
      `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {\n${dark.map((line) => `  ${line}`).join("\n")}\n  }\n}`,
      `:root[data-theme="dark"] {\n${dark.join("\n")}\n}`
    );
  }
  return `/* Tokens read from the native source; each is declared in the file its usage note names. */\n${blocks.join("\n")}\n`;
}

type Family = { tokens: Entry[]; themes?: typeof NATIVE_THEMES } & Record<string, unknown>;

/**
 * The tokens document of the native client, merged into `web` (the web
 * importer's `tokens.json`) when the repo has one: a shared token already
 * there only gets a note that the native client declares it too.
 */
export function tokensDocument(
  tokens: readonly PlannedToken[],
  usage: Usage,
  web: Record<string, unknown> | null
): TokensDocument {
  const json: Record<string, Family> = {};
  for (const [name, family] of Object.entries(web ?? {})) {
    const record = asRecord(family);
    if (record)
      json[name] = {
        ...record,
        tokens: [...(Array.isArray(record.tokens) ? (record.tokens as Entry[]) : [])]
      } as Family;
  }
  let count = 0;
  for (const token of tokens) {
    const { family, entry } = entryOf(token, usage);
    const existing = json[family]?.tokens.find((candidate) => candidate.name === entry.name);
    if (existing && token.status === "shared") {
      existing.usage = `${existing.usage}; also ${token.token.owner}.${token.token.name} in ${token.token.file}`;
      continue;
    }
    const group = (json[family] ??= { tokens: [] });
    group.tokens.push(entry);
    count += 1;
    if (family === "color" && token.token.dark) group.themes ??= NATIVE_THEMES;
  }
  const total = Object.values(json).reduce((sum, family) => sum + family.tokens.length, 0);
  void count;
  return { json, css: stylesheet(tokens, usage), count: total };
}
