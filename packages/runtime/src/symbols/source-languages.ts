/**
 * The one extension → language table: the LSP `languageId` and the
 * tree-sitter grammar a file is parsed with. The symbol index, the LSP client
 * and the post-edit syntax check read it; which server serves an extension
 * stays in `lsp/defaults.json`.
 */

export interface SourceLanguage {
  /** LSP `languageId`; tsserver derives JSX parsing from the `*react` ids. */
  languageId: string;
  /** `tree-sitter-<grammar>.wasm`. */
  grammar: string;
}

const typescript: SourceLanguage = { languageId: "typescript", grammar: "typescript" };
const javascript: SourceLanguage = { languageId: "javascript", grammar: "javascript" };
const cpp: SourceLanguage = { languageId: "cpp", grammar: "cpp" };
const c: SourceLanguage = { languageId: "c", grammar: "c" };
const kotlin: SourceLanguage = { languageId: "kotlin", grammar: "kotlin" };

const SOURCE_LANGUAGES: Readonly<Record<string, SourceLanguage>> = {
  ".ts": typescript,
  ".mts": typescript,
  ".cts": typescript,
  ".tsx": { languageId: "typescriptreact", grammar: "tsx" },
  ".js": javascript,
  ".mjs": javascript,
  ".cjs": javascript,
  ".jsx": { languageId: "javascriptreact", grammar: "javascript" },
  ".py": { languageId: "python", grammar: "python" },
  ".rs": { languageId: "rust", grammar: "rust" },
  ".go": { languageId: "go", grammar: "go" },
  ".cpp": cpp,
  ".cc": cpp,
  ".cxx": cpp,
  ".hpp": cpp,
  ".hh": cpp,
  ".hxx": cpp,
  ".c": c,
  ".h": c,
  ".cs": { languageId: "csharp", grammar: "c_sharp" },
  ".rb": { languageId: "ruby", grammar: "ruby" },
  ".java": { languageId: "java", grammar: "java" },
  ".php": { languageId: "php", grammar: "php" },
  ".swift": { languageId: "swift", grammar: "swift" },
  ".kt": kotlin,
  ".kts": kotlin
};

/** The language of a file extension, with or without the leading dot, any case. */
export function sourceLanguageForExtension(ext: string): SourceLanguage | undefined {
  const lower = ext.toLowerCase();
  return SOURCE_LANGUAGES[lower.startsWith(".") ? lower : `.${lower}`];
}

/** Source and style-sheet languages read as text that have no tree-sitter grammar. */
const GRAMMARLESS_SOURCE_EXTENSIONS = [
  "sh",
  "bash",
  "zsh",
  "fish",
  "ps1",
  "r",
  "sql",
  "graphql",
  "gql",
  "proto",
  "vue",
  "svelte",
  "astro",
  "css",
  "scss",
  "sass",
  "less"
];

/**
 * Every extension (no dot) of source code or a style sheet: the parsed
 * languages above plus the grammar-less ones. The document plane admits these
 * as text and the knowledge index treats them as code.
 */
export const SOURCE_TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
  ...Object.keys(SOURCE_LANGUAGES).map((ext) => ext.slice(1)),
  ...GRAMMARLESS_SOURCE_EXTENSIONS
]);
