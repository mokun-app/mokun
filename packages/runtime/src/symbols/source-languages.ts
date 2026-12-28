/**
 * The one extension → language table: the LSP `languageId` and, for the
 * languages the symbol index parses, the tree-sitter grammar. The symbol index, the LSP client
 * and the post-edit syntax check read it; which server serves an extension
 * stays in `lsp/defaults.json`.
 */

export interface SourceLanguage {
  /** LSP `languageId`; tsserver derives JSX parsing from the `*react` ids. */
  languageId: string;
  /** `tree-sitter-<grammar>.wasm`; absent when Mokun has no grammar for the language. */
  grammar?: string;
}

const typescript: SourceLanguage = { languageId: "typescript", grammar: "typescript" };
const javascript: SourceLanguage = { languageId: "javascript", grammar: "javascript" };
const cpp: SourceLanguage = { languageId: "cpp", grammar: "cpp" };
const c: SourceLanguage = { languageId: "c", grammar: "c" };
const kotlin: SourceLanguage = { languageId: "kotlin", grammar: "kotlin" };
const shell: SourceLanguage = { languageId: "shellscript" };
const graphql: SourceLanguage = { languageId: "graphql" };
const elixir: SourceLanguage = { languageId: "elixir" };
const clojure: SourceLanguage = { languageId: "clojure" };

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
  ".kts": kotlin,
  ".sh": shell,
  ".bash": shell,
  ".zsh": shell,
  ".fish": { languageId: "fish" },
  ".ps1": { languageId: "powershell" },
  ".r": { languageId: "r" },
  ".sql": { languageId: "sql" },
  ".graphql": graphql,
  ".gql": graphql,
  ".proto": { languageId: "proto" },
  ".vue": { languageId: "vue" },
  ".svelte": { languageId: "svelte" },
  ".astro": { languageId: "astro" },
  ".css": { languageId: "css" },
  ".scss": { languageId: "scss" },
  ".sass": { languageId: "sass" },
  ".less": { languageId: "less" },
  ".lua": { languageId: "lua" },
  ".zig": { languageId: "zig" },
  ".ex": elixir,
  ".exs": elixir,
  ".dart": { languageId: "dart" },
  ".hs": { languageId: "haskell" },
  ".ml": { languageId: "ocaml" },
  ".mli": { languageId: "ocaml.interface" },
  ".tf": { languageId: "terraform" },
  ".tfvars": { languageId: "terraform-vars" },
  ".gleam": { languageId: "gleam" },
  ".clj": clojure,
  ".cljs": clojure,
  ".cljc": clojure,
  ".nix": { languageId: "nix" }
};

/** The language of a file extension, with or without the leading dot, any case. */
export function sourceLanguageForExtension(ext: string): SourceLanguage | undefined {
  const lower = ext.toLowerCase();
  return SOURCE_LANGUAGES[lower.startsWith(".") ? lower : `.${lower}`];
}

/**
 * Every extension (no dot) of source code or a style sheet. The document plane
 * admits these as text and the knowledge index treats them as code.
 */
export const SOURCE_TEXT_EXTENSIONS: ReadonlySet<string> = new Set(
  Object.keys(SOURCE_LANGUAGES).map((ext) => ext.slice(1))
);
