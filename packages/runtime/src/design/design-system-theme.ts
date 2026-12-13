import {
  parseDesignTokensCss,
  parseFontFaces,
  tokenFontFaces,
  type ParsedDesignTokens
} from "./design-system-tokens.js";
import {
  collectToken,
  emptyTheme,
  familyKind,
  finishDraft,
  FONT_ROLES,
  hasPalette,
  hasTheme,
  isBaseBlock,
  isThemeBlock,
  newDraft,
  resolveVars,
  samePalette,
  tokenKey,
  type FamilyKind
} from "./design-system-theme-draft.js";
import type { DesignSystemTheme, DesignThemePalette } from "./design-system-theme-types.js";

export * from "./design-system-theme-types.js";

/** The theme of a stylesheet's custom properties (`tokens.css`), or null. */
export function designThemeFromCss(css: string): DesignSystemTheme | null {
  const blocks = parseDesignTokensCss(css);
  const base = new Map<string, string>();
  for (const block of blocks.filter(isBaseBlock)) {
    for (const [name, value] of block.vars) base.set(name, value);
  }
  const theme = emptyTheme();
  const collect = (
    vars: Map<string, string>,
    lookup: (name: string) => string | undefined,
    wide: DesignSystemTheme | null
  ): DesignThemePalette => {
    const draft = newDraft(wide);
    for (const [name, raw] of vars) {
      const value = resolveVars(raw, lookup);
      if (value !== null) collectToken(draft, name, value, null, raw.includes("var("));
    }
    return finishDraft(draft);
  };
  const basePalette = collect(base, (name) => base.get(name), theme);
  if (hasPalette(basePalette)) theme.palettes.push(basePalette);
  for (const block of blocks.filter((entry) => !isBaseBlock(entry) && isThemeBlock(entry))) {
    const merged = new Map([...base, ...block.vars]);
    const own = collect(block.vars, (name) => block.vars.get(name) ?? base.get(name), null);
    if (!hasPalette(own)) continue;
    // A theme block restates only what changes: read it over the base, in base order.
    const palette = collect(merged, (name) => merged.get(name), null);
    if (!theme.palettes.some((entry) => samePalette(entry, palette))) theme.palettes.push(palette);
    const selector = block.path.map((part) => part.replace(/\s+/g, " ").trim()).join(" ");
    if (!(theme.themeSelectors ??= []).includes(selector)) theme.themeSelectors.push(selector);
  }
  const faces = parseFontFaces(css);
  if (faces.length > 0) theme.fontFaces = faces;
  return hasTheme(theme) ? theme : null;
}

/** The theme of a list-shaped `tokens.json` (one palette per declared color theme), or null. */
export function designThemeFromTokens(parsed: ParsedDesignTokens | null): DesignSystemTheme | null {
  if (!parsed) return null;
  const theme = emptyTheme();
  const entries = [
    ...(parsed.color?.tokens ?? []).map((token) => ({ token, kind: null as FamilyKind })),
    ...parsed.families.flatMap((family) =>
      family.tokens.map((token) => ({ token, kind: familyKind(family.name) }))
    )
  ];
  const themeIds =
    parsed.color && parsed.color.themes.length > 0
      ? parsed.color.themes.map((entry) => entry.id)
      : [null];
  themeIds.forEach((id, index) => {
    const draft = newDraft(index === 0 ? theme : null);
    for (const { token, kind } of entries) {
      const value =
        typeof token.value === "string"
          ? token.value
          : id !== null
            ? (token.value[id] ?? "")
            : (Object.values(token.value)[0] ?? "");
      collectToken(draft, token.name, value, kind);
    }
    const palette = finishDraft(draft);
    if (hasPalette(palette) && !theme.palettes.some((p) => samePalette(p, palette))) {
      theme.palettes.push(palette);
    }
  });
  for (const [key, stack] of parsed.type?.families ?? []) {
    const role = FONT_ROLES[tokenKey(key).replace(/^font-/, "")];
    if (role && theme.fonts[role] === undefined) {
      theme.fonts[role] = stack;
      if (theme.names) theme.names.fonts[role] = `--font-${key.replace(/^font-/, "")}`;
    }
  }
  const faces = tokenFontFaces(parsed);
  if (faces.length > 0) theme.fontFaces = faces;
  return hasTheme(theme) ? theme : null;
}
