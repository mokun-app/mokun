/**
 * Syntax language resolution for the CodeMirror engine. `@codemirror/language-data`
 * lists ~150 languages whose parsers load lazily (`LanguageDescription.load()`),
 * so Vite code-splits every pack and the editor only downloads what a file
 * needs. CodeMirror types stay inside the `editor-*` engine modules.
 */

import { LanguageDescription, type LanguageSupport } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { basename } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";

/** Extension-less / dotfile names language-data does not map itself. */
const FILENAME_ALIASES: Readonly<Record<string, string>> = {
  ".bashrc": "Shell",
  ".zshrc": "Shell",
  ".profile": "Shell",
  ".env": "Properties files",
  ".gitignore": "Properties files",
  ".npmrc": "Properties files",
  ".editorconfig": "Properties files"
};

export function resolveLanguageDescription(fileName: string): LanguageDescription | null {
  const name = basename(fileName);
  const alias = FILENAME_ALIASES[name] ?? FILENAME_ALIASES[name.toLowerCase()];
  if (alias) return LanguageDescription.matchLanguageName(languages, alias, false);
  // language-data matches extensions case-sensitively; `README.MD` is Markdown too.
  return (
    LanguageDescription.matchFilename(languages, name) ??
    LanguageDescription.matchFilename(languages, name.toLowerCase())
  );
}

export function describeCodeMirrorLanguage(fileName: string): string {
  return resolveLanguageDescription(fileName)?.name ?? uiText("editor.plainText");
}

/** Loads the language support for `fileName`, or null for plain text / load failure. */
export async function loadLanguageSupport(fileName: string): Promise<LanguageSupport | null> {
  const description = resolveLanguageDescription(fileName);
  if (!description) return null;
  try {
    return await description.load();
  } catch {
    // A failed chunk load degrades to plain text; editing still works.
    return null;
  }
}
