import { isRecord } from "../utils/unknown-record.js";
import { withStatusOnRoles } from "./design-on-roles.js";
import { withSystemMarker } from "./design-system-marker.js";

/**
 * The one reader of a design system's machine-readable tokens.
 *
 * - `tokens.json`, list-shaped (the token file of a design system kept as
 *   files next to a `design-system.json` index, e.g. a Claude Design System
 *   download): every family is `{ tokens: [{ name, value, usage }] }`,
 *   `color` adds `themes` and per-theme values (other families may carry them
 *   too), `type` holds fonts, families and text styles. `parseDesignTokens`
 *   reads it once; `renderDesignTokens` prints it as Markdown tables.
 * - `tokens.css`: CSS custom properties per rule block (`parseDesignTokensCss`).
 *
 * Anything else in a file is skipped, never guessed.
 */

export interface RenderedDesignTokens {
  markdown: string;
  count: number;
}

/** A token value: one string, or one string per theme id (`{ light, dark }`). */
export type DesignTokenValue = string | Readonly<Record<string, string>>;

export interface DesignToken {
  name: string;
  value: DesignTokenValue;
  usage: string;
}

export interface DesignTokenTypeStyle {
  name: string;
  group: string;
  family: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
}

export interface ParsedDesignTokens {
  color: { themes: Array<{ id: string; name: string }>; tokens: DesignToken[] } | null;
  type: {
    fonts: Array<{ family: string; weight: string; file: string; style?: string }>;
    /** `[key, font stack]` in file order. */
    families: Array<[string, string]>;
    styles: DesignTokenTypeStyle[];
  } | null;
  /** Every other list-shaped family (spacing, radius, shadow, …) in file order. */
  families: Array<{ name: string; tokens: DesignToken[] }>;
}

const text = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "number" ? String(value) : "";

const tokenValue = (value: unknown): DesignTokenValue =>
  isRecord(value)
    ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, text(entry)]))
    : text(value);

const tokenList = (value: unknown): DesignToken[] =>
  (isRecord(value) && Array.isArray(value.tokens) ? value.tokens : []).flatMap((token) =>
    isRecord(token) && text(token.name)
      ? [{ name: text(token.name), value: tokenValue(token.value), usage: text(token.usage) }]
      : []
  );

function parseColor(color: unknown): ParsedDesignTokens["color"] {
  if (!isRecord(color)) return null;
  const themes = (Array.isArray(color.themes) ? color.themes : []).flatMap((theme) =>
    isRecord(theme) && text(theme.id) ? [{ id: text(theme.id), name: text(theme.name) }] : []
  );
  const tokens = tokenList(color);
  return tokens.length > 0 ? { themes, tokens } : null;
}

function parseType(type: unknown): ParsedDesignTokens["type"] {
  if (!isRecord(type)) return null;
  const fonts = (Array.isArray(type.fonts) ? type.fonts : []).flatMap((font) =>
    isRecord(font) && text(font.family)
      ? [
          {
            family: text(font.family),
            weight: text(font.weight),
            file: text(font.file),
            ...(text(font.style) ? { style: text(font.style) } : {})
          }
        ]
      : []
  );
  const families = isRecord(type.families)
    ? Object.entries(type.families).flatMap(
        ([key, stack]): Array<[string, string]> => (text(stack) ? [[key, text(stack)]] : [])
      )
    : [];
  const styles = (Array.isArray(type.groups) ? type.groups : []).flatMap((group) => {
    if (!isRecord(group) || !Array.isArray(group.styles)) return [];
    return group.styles.flatMap((style) =>
      isRecord(style) && text(style.name)
        ? [
            {
              name: text(style.name),
              group: text(group.name),
              family: text(style.family ?? group.family),
              fontSize: text(style.fontSize),
              lineHeight: text(style.lineHeight),
              fontWeight: text(style.fontWeight)
            }
          ]
        : []
    );
  });
  return fonts.length + families.length + styles.length > 0 ? { fonts, families, styles } : null;
}

/** The structured tokens of a list-shaped `tokens.json`, or null when it holds none. */
export function parseDesignTokens(raw: unknown): ParsedDesignTokens | null {
  if (!isRecord(raw)) return null;
  const parsed: ParsedDesignTokens = {
    color: parseColor(raw.color),
    type: parseType(raw.type),
    families: Object.entries(raw)
      .filter(([key, value]) => key !== "color" && key !== "type" && isRecord(value))
      .flatMap(([name, value]) => {
        const tokens = tokenList(value);
        return tokens.length > 0 ? [{ name, tokens }] : [];
      })
  };
  return parsed.color || parsed.type || parsed.families.length > 0 ? parsed : null;
}

/** One rule block of a stylesheet that declares custom properties. */
export interface DesignTokenCssBlock {
  /** Selectors from the outermost rule (e.g. an `@media` query) to this block. */
  path: string[];
  /** `--name` (without the dashes) → value as written, in declaration order. */
  vars: Map<string, string>;
}

function addDeclarations(target: Map<string, string>, chunk: string): void {
  for (const declaration of chunk.split(";")) {
    const match = /^\s*--([A-Za-z0-9_-]+)\s*:\s*([\s\S]*?)\s*(?:!important\s*)?$/.exec(declaration);
    if (match && match[2]) target.set(match[1]!, match[2]);
  }
}

/**
 * Custom properties of a stylesheet (`tokens.css`), per rule block, in source
 * order. Nested rules (`@media (…) { :root { … } }`) keep their path.
 */
export function parseDesignTokensCss(css: string): DesignTokenCssBlock[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks: DesignTokenCssBlock[] = [];
  const stack: Array<{ selector: string; vars: Map<string, string> }> = [];
  let buffer = "";
  for (const char of source) {
    if (char === "{") {
      const cut = buffer.lastIndexOf(";");
      const top = stack[stack.length - 1];
      if (top && cut >= 0) addDeclarations(top.vars, buffer.slice(0, cut));
      stack.push({ selector: buffer.slice(cut + 1).trim(), vars: new Map() });
      buffer = "";
    } else if (char === "}") {
      const top = stack.pop();
      if (top) {
        addDeclarations(top.vars, buffer);
        if (top.vars.size > 0) {
          blocks.push({
            path: [...stack.map((entry) => entry.selector), top.selector],
            vars: top.vars
          });
        }
      }
      buffer = "";
    } else {
      buffer += char;
    }
  }
  return blocks;
}

/** One `@font-face` rule: its family and first local (relative) source, as written. */
export interface DesignFontFace {
  family: string;
  /** Relative to the stylesheet (or to the `tokens.json`) that declares it. */
  src: string;
  weight?: string;
  style?: string;
}

const unquote = (value: string): string => value.trim().replace(/^(['"])(.*)\1$/, "$2");

/** A relative file reference (no scheme, no root, no parent hop), or null. */
export function localTokenFileRef(ref: string): string | null {
  const clean = unquote(ref).replace(/[?#].*$/, "");
  if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith("/")) return null;
  const parts = clean.split("/").filter((part) => part && part !== ".");
  return parts.length > 0 && !parts.includes("..") ? parts.join("/") : null;
}

/** `@font-face` rules of a stylesheet with a local source (remote-only faces are skipped). */
export function parseFontFaces(css: string): DesignFontFace[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const faces: DesignFontFace[] = [];
  for (const match of source.matchAll(/@font-face\s*\{([^}]*)\}/gi)) {
    const body = match[1]!;
    const field = (name: string): string | undefined =>
      new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(body)?.[1]?.trim();
    const family = unquote(field("font-family") ?? "");
    const src = [...(field("src") ?? "").matchAll(/url\(\s*([^)]+?)\s*\)/gi)]
      .map((url) => localTokenFileRef(url[1]!))
      .find((ref): ref is string => ref !== null);
    if (!family || !src) continue;
    const weight = field("font-weight");
    const style = field("font-style");
    faces.push({ family, src, ...(weight ? { weight } : {}), ...(style ? { style } : {}) });
  }
  return faces;
}

/** Font faces of a parsed `tokens.json` (its `type.fonts` with a file). */
export function tokenFontFaces(parsed: ParsedDesignTokens | null): DesignFontFace[] {
  return (parsed?.type?.fonts ?? []).flatMap((font) => {
    const src = localTokenFileRef(font.file);
    return src
      ? [
          {
            family: font.family,
            src,
            ...(font.weight ? { weight: font.weight } : {}),
            ...(font.style ? { style: font.style } : {})
          }
        ]
      : [];
  });
}

const cssIdent = (name: string): string => name.trim().replace(/[^A-Za-z0-9_-]+/g, "-");
const safeCssValue = (value: string): string | null =>
  value.trim() && !/[;{}<>\\\p{Cc}]|\/\*/u.test(value) ? value.trim() : null;

/**
 * A double-quoted CSS string for any text: characters that end the string, the
 * style element or a rule, or that this package's line-based stylesheet readers
 * would take for structure, become hex escapes — no name or path written into a
 * generated stylesheet can leave its string.
 */
export function cssQuoted(value: string): string {
  return `"${value.replace(/[\p{Cc}"\\<>{};*]/gu, (char) => `\\${char.charCodeAt(0).toString(16)} `)}"`;
}

/** Text for a CSS comment: with no asterisk in it, nothing can close the comment early. */
export const cssCommentText = (value: string): string => value.replace(/\*/g, "");

const FONT_FORMATS: Readonly<Record<string, string>> = {
  woff2: "woff2",
  woff: "woff",
  ttf: "truetype",
  otf: "opentype"
};

/**
 * A `tokens.json` as the stylesheet a page links (`tokens.css`): every token
 * as a custom property — the first color theme on `:root`, every further
 * theme on `[data-theme="<id>"]`, a theme with the id `dark` also under
 * `prefers-color-scheme: dark` — font families as `--font-<key>`, and an
 * `@font-face` per font file. Null when the file holds no token.
 */
export function renderDesignTokensCss(parsed: ParsedDesignTokens | null): string | null {
  if (!parsed) return null;
  const themeIds = parsed.color?.themes.map((theme) => theme.id) ?? [];
  const tokens = [
    ...(parsed.color?.tokens ?? []),
    ...parsed.families.flatMap((family) => family.tokens)
  ];
  const declarations = (themeId: string | null, onlyThemed: boolean): string[] =>
    tokens.flatMap((token) => {
      if (typeof token.value === "string") {
        const value = onlyThemed ? null : safeCssValue(token.value);
        return value ? [`  --${cssIdent(token.name)}: ${value};`] : [];
      }
      const raw =
        themeId !== null ? token.value[themeId] : (Object.values(token.value)[0] ?? undefined);
      const value = raw ? safeCssValue(raw) : null;
      return value ? [`  --${cssIdent(token.name)}: ${value};`] : [];
    });
  const fonts = (parsed.type?.families ?? []).flatMap(([key, stack]) => {
    const value = safeCssValue(stack);
    const name = cssIdent(key).replace(/^font-/, "");
    return value ? [`  --font-${name}: ${value};`] : [];
  });
  const base = [...declarations(themeIds[0] ?? null, false), ...fonts];
  if (base.length === 0) return null;
  const faces = tokenFontFaces(parsed).map((face) => {
    const format = FONT_FORMATS[face.src.split(".").pop()?.toLowerCase() ?? ""];
    return `@font-face{font-family:${cssQuoted(face.family)};src:url(${cssQuoted(face.src)})${
      format ? ` format("${format}")` : ""
    };${face.weight && safeCssValue(face.weight) ? `font-weight:${face.weight};` : ""}${
      face.style && safeCssValue(face.style) ? `font-style:${face.style};` : ""
    }font-display:swap}`;
  });
  const blocks = themeIds.slice(1).flatMap((id) => {
    const own = declarations(id, true);
    if (own.length === 0) return [];
    const body = own.join("\n");
    const selector = `:root[data-theme="${cssIdent(id)}"]`;
    return id === "dark"
      ? [
          `@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){\n${body}\n}}`,
          `${selector}{\n${body}\n}`
        ]
      : [`${selector}{\n${body}\n}`];
  });
  return withSystemMarker(
    withStatusOnRoles(
      [
        "/* Generated from tokens.json. */",
        ...faces,
        `:root{\n${base.join("\n")}\n}`,
        ...blocks,
        ""
      ].join("\n")
    )
  );
}

const cell = (value: string): string => value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();

function table(header: string[], rows: string[][]): string {
  return [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...rows.map((row) => `| ${row.join(" | ")} |`)
  ].join("\n");
}

function colorSection(color: NonNullable<ParsedDesignTokens["color"]>): {
  markdown: string;
  count: number;
} {
  const { themes } = color;
  const rows = color.tokens.map(({ name, value, usage }) => {
    const perTheme =
      themes.length > 0
        ? themes.map((theme) =>
            cell(
              typeof value === "string"
                ? theme === themes[0]
                  ? value
                  : ""
                : (value[theme.id] ?? "")
            )
          )
        : [cell(typeof value === "string" ? value : (Object.values(value)[0] ?? ""))];
    return [`\`${cell(name)}\``, ...perTheme, cell(usage)];
  });
  const valueHeaders = themes.length > 0 ? themes.map((t) => t.name || t.id) : ["Value"];
  return {
    markdown: ["### Color", "", table(["Token", ...valueHeaders, "Usage"], rows)].join("\n"),
    count: rows.length
  };
}

function typeSection(type: NonNullable<ParsedDesignTokens["type"]>): {
  markdown: string;
  count: number;
} {
  const parts: string[] = [];
  const fonts = type.fonts.map(
    (font) =>
      `- ${cell(font.family)}${font.weight ? ` ${cell(font.weight)}` : ""}${
        font.file ? ` — \`${cell(font.file)}\`` : ""
      }`
  );
  if (fonts.length > 0) parts.push("Fonts:", ...fonts);
  const families = type.families.map(([key, stack]) => `- \`${key}\`: ${cell(stack)}`);
  if (families.length > 0) parts.push(...(parts.length ? [""] : []), "Families:", ...families);
  const rows = type.styles.map((style) => [
    `\`${cell(style.name)}\``,
    cell(style.group),
    cell(style.family),
    cell(style.fontSize),
    cell(style.lineHeight),
    cell(style.fontWeight)
  ]);
  if (rows.length > 0) {
    parts.push(
      ...(parts.length ? [""] : []),
      table(["Style", "Group", "Family", "Size", "Line height", "Weight"], rows)
    );
  }
  return { markdown: ["### Type", "", ...parts].join("\n"), count: rows.length };
}

/** A per-theme value (`{ light, dark }`) outside the color family: one cell, theme by theme. */
const valueCell = (value: DesignTokenValue): string =>
  typeof value === "string"
    ? cell(value)
    : Object.entries(value)
        .flatMap(([theme, entry]) => (entry ? [`${theme}: ${cell(entry)}`] : []))
        .join("; ");

function familySection(name: string, tokens: DesignToken[]): { markdown: string; count: number } {
  const rows = tokens.map((token) => [
    `\`${cell(token.name)}\``,
    valueCell(token.value),
    cell(token.usage)
  ]);
  const title = name.charAt(0).toUpperCase() + name.slice(1);
  return {
    markdown: [`### ${title}`, "", table(["Token", "Value", "Usage"], rows)].join("\n"),
    count: rows.length
  };
}

/** The tables, or null when the file holds no list-shaped family. */
export function renderDesignTokens(raw: unknown): RenderedDesignTokens | null {
  const parsed = parseDesignTokens(raw);
  if (!parsed) return null;
  const sections = [
    ...(parsed.color ? [colorSection(parsed.color)] : []),
    ...(parsed.type ? [typeSection(parsed.type)] : []),
    ...parsed.families.map((family) => familySection(family.name, family.tokens))
  ];
  return {
    markdown: sections.map((section) => section.markdown).join("\n\n"),
    count: sections.reduce((sum, section) => sum + section.count, 0)
  };
}
