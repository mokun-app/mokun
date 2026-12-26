/** A `tokens.json` printed as Markdown tables. */

import {
  parseDesignTokens,
  type DesignToken,
  type DesignTokenValue,
  type ParsedDesignTokens
} from "./design-system-tokens.js";

export interface RenderedDesignTokens {
  markdown: string;
  count: number;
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
