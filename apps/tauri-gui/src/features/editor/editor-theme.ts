/**
 * CodeMirror chrome + syntax theme built from the app palette tokens so the
 * editor matches the warm Swift-derived light/dark surfaces (gutter,
 * selection, cursor, active line, search panel, tooltips). Engine-internal:
 * feature code never imports this module.
 */

import { HighlightStyle, syntaxHighlighting, type TagStyle } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { DARK_SYNTAX, LIGHT_SYNTAX } from "../../ui/theme/palette.generated.js";
import {
  fontStacks,
  paletteFor,
  typeScale,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

/**
 * Syntax hues. Keyword = accent and string = success (palette roles, as on the
 * Mac); the rest are the generated `syntax` colors of `contracts/palette.json`,
 * the Mac `MokunTheme.syntax*` values (property and regexp have no Mac use).
 */
interface SyntaxColors {
  keyword: string;
  string: string;
  number: string;
  comment: string;
  fn: string;
  type: string;
  decorator: string;
  property: string;
  regexp: string;
}

export function syntaxColors(mode: ThemeMode): SyntaxColors {
  const palette = paletteFor(mode);
  const { function: fn, ...hues } = mode === "dark" ? DARK_SYNTAX : LIGHT_SYNTAX;
  return { keyword: palette.accent, string: palette.success, fn, ...hues };
}

/** Tag -> style table shared by the editor and the transcript's code blocks. */
export function syntaxStyleSpecs(mode: ThemeMode): TagStyle[] {
  const palette = paletteFor(mode);
  const c = syntaxColors(mode);
  return [
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: c.keyword },
    { tag: [t.definitionKeyword, t.modifier, t.self], color: c.keyword },
    { tag: [t.string, t.special(t.string), t.character, t.docString], color: c.string },
    { tag: [t.number, t.bool, t.null, t.atom, t.unit], color: c.number },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: c.comment },
    { tag: t.comment, fontStyle: "italic" },
    { tag: [t.function(t.variableName), t.function(t.propertyName)], color: c.fn },
    { tag: [t.macroName, t.labelName], color: c.fn },
    { tag: [t.typeName, t.className, t.namespace], color: c.type },
    { tag: t.annotation, color: c.decorator },
    { tag: [t.propertyName, t.attributeName], color: c.property },
    { tag: [t.tagName, t.angleBracket], color: c.keyword },
    { tag: [t.regexp, t.escape, t.special(t.variableName)], color: c.regexp },
    { tag: [t.operator, t.punctuation, t.separator], color: palette.inkSecondary },
    { tag: [t.meta, t.processingInstruction], color: palette.inkMuted },
    { tag: t.heading, fontWeight: "700", color: c.keyword },
    { tag: t.strong, fontWeight: "700" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    { tag: [t.link, t.url], color: c.fn, textDecoration: "underline" },
    { tag: t.invalid, color: palette.danger },
    { tag: [t.inserted], color: c.string },
    { tag: [t.deleted], color: palette.danger }
  ];
}

function highlightFor(mode: ThemeMode): HighlightStyle {
  return HighlightStyle.define(syntaxStyleSpecs(mode));
}

function chromeFor(mode: ThemeMode): Extension {
  const palette = paletteFor(mode);
  const dark = mode === "dark";
  const field = {
    background: withAlpha(palette.panelMuted, 0.9),
    border: `1px solid ${palette.borderSoft}`,
    borderRadius: "5px",
    color: palette.ink,
    font: "inherit",
    padding: "2px 6px"
  };
  return EditorView.theme(
    {
      "&": {
        height: "100%",
        color: palette.ink,
        backgroundColor: palette.panelBackground,
        fontSize: `${typeScale.monoCaption}px`
      },
      "&.cm-focused": { outline: "none" },
      ".cm-scroller": { fontFamily: fontStacks.mono, lineHeight: "1.55" },
      ".cm-content": { caretColor: palette.ink, padding: "6px 0" },
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: palette.ink, borderLeftWidth: "1.5px" },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
        { backgroundColor: withAlpha(palette.accent, dark ? 0.32 : 0.24) },
      ".cm-activeLine": { backgroundColor: withAlpha(palette.accent, dark ? 0.07 : 0.06) },
      ".cm-gutters": {
        backgroundColor: palette.panelBackground,
        color: palette.inkMuted,
        border: "none",
        borderRight: `1px solid ${withAlpha(palette.borderSoft, 0.55)}`
      },
      ".cm-activeLineGutter": { backgroundColor: "transparent", color: palette.ink },
      ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 14px", minWidth: "32px" },
      ".cm-foldGutter .cm-gutterElement": { padding: "0 4px", color: palette.inkMuted },
      ".cm-foldPlaceholder": {
        backgroundColor: withAlpha(palette.accent, 0.14),
        border: "none",
        color: palette.inkSecondary,
        padding: "0 6px",
        borderRadius: "4px"
      },
      "&.cm-focused .cm-matchingBracket": {
        backgroundColor: withAlpha(palette.accent, 0.18),
        outline: `1px solid ${withAlpha(palette.accentFill, 0.55)}`
      },
      "&.cm-focused .cm-nonmatchingBracket": { color: palette.danger },
      ".cm-selectionMatch": { backgroundColor: withAlpha(palette.accent, dark ? 0.16 : 0.12) },
      ".cm-searchMatch": {
        backgroundColor: withAlpha(palette.accentSoft, dark ? 0.35 : 0.45),
        outline: `1px solid ${withAlpha(palette.accentFill, 0.4)}`
      },
      ".cm-searchMatch.cm-searchMatch-selected": {
        backgroundColor: withAlpha(palette.accent, dark ? 0.55 : 0.45)
      },
      ".cm-panels": {
        backgroundColor: palette.chromeRaised,
        color: palette.ink,
        fontFamily: fontStacks.chrome,
        fontSize: "12px"
      },
      ".cm-panels.cm-panels-top": { borderBottom: `1px solid ${palette.borderSoft}` },
      ".cm-panels.cm-panels-bottom": { borderTop: `1px solid ${palette.borderSoft}` },
      ".cm-panel.cm-search": { padding: "6px 32px 6px 10px" },
      ".cm-panel.cm-search input, .cm-panel.cm-gotoLine input": field,
      ".cm-panel.cm-search input[type=checkbox]": { accentColor: palette.accent },
      ".cm-panel.cm-search label": { color: palette.inkSecondary, fontSize: "11px" },
      ".cm-button": {
        backgroundImage: "none",
        background: withAlpha(palette.panelMuted, 0.9),
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: "5px",
        color: palette.ink,
        font: "inherit",
        padding: "2px 8px"
      },
      ".cm-panel button[name=close]": { color: palette.inkMuted, fontSize: "16px" },
      ".cm-tooltip": {
        backgroundColor: palette.chromeRaised,
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: "8px",
        color: palette.ink
      },
      ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
        backgroundColor: palette.accent,
        color: "#FFFFFF"
      }
    },
    { dark }
  );
}

export function editorThemeExtension(mode: ThemeMode): Extension {
  return [chromeFor(mode), syntaxHighlighting(highlightFor(mode))];
}
