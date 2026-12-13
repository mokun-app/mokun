import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Language, Parser, Query } from "web-tree-sitter";
import {
  cQuery,
  cppQuery,
  csharpQuery,
  goQuery,
  javaQuery,
  javascriptQuery,
  kotlinQuery,
  phpQuery,
  pythonQuery,
  rubyQuery,
  rustQuery,
  swiftQuery,
  typescriptQuery
} from "./queries/index.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { sourceLanguageForExtension } from "./source-languages.js";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const requireFromHere = createRequire(import.meta.url);

/**
 * A file inside an installed package, found by Node module resolution from
 * this module — never from `process.cwd()`. `mokun exec` runs with the user's
 * workspace as cwd, where a cwd-relative lookup pointed `workspace_edit_anchored`
 * at `<workspace>/node_modules/web-tree-sitter/` and failed with ENOENT.
 */
function resolvePackageFile(specifier: string): string | undefined {
  try {
    return requireFromHere.resolve(specifier);
  } catch (error) {
    noteSuppressedError("language-parser.resolvePackageFile", error, "probe");
    return undefined;
  }
}

function packageDir(packageName: string): string | undefined {
  const manifest = resolvePackageFile(`${packageName}/package.json`);
  return manifest ? path.dirname(manifest) : undefined;
}

export interface LanguageParserEntry {
  parser: Parser;
  query: Query | null;
}

export type LanguageParserMap = Record<string, LanguageParserEntry>;

let isParserInitialized = false;
let initializationPromise: Promise<void> | null = null;
/** Keyed by grammar name and patch, and holding the load itself so concurrent callers share it. */
const languageCache = new Map<string, Promise<Language>>();
const patchIds = new WeakMap<object, number>();
let nextPatchId = 1;
/** One WASM parser per grammar: `parse()` is synchronous, so callers never interleave on it. */
const parserCache = new Map<string, Parser>();
const queryCache = new Map<string, Query | null>();

function resolveWasmPath(fileName: string): string {
  const candidates = [
    resolvePackageFile(`web-tree-sitter/${fileName}`),
    path.join(moduleDir, fileName),
    path.join(moduleDir, "..", fileName)
  ].filter((candidate): candidate is string => candidate !== undefined);
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return candidates[0]!;
}

async function initializeParser(): Promise<void> {
  if (isParserInitialized) return;
  if (!initializationPromise) {
    initializationPromise = Parser.init({
      locateFile(scriptName: string) {
        return resolveWasmPath(scriptName);
      }
    }).then(
      () => {
        isParserInitialized = true;
      },
      (error: unknown) => {
        // A failed init is retried by the next caller, not cached.
        initializationPromise = null;
        throw error;
      }
    );
  }
  await initializationPromise;
}

async function loadLanguage(
  langName: string,
  patch?: (wasm: Uint8Array) => Uint8Array
): Promise<Language> {
  const wasmName = `tree-sitter-${langName}.wasm`;
  const wasmDir = packageDir("tree-sitter-wasms");
  const searchPaths = [
    ...(wasmDir ? [path.join(wasmDir, "out", wasmName)] : []),
    path.join(moduleDir, wasmName),
    path.join(moduleDir, "..", wasmName)
  ];

  for (const wasmPath of searchPaths) {
    try {
      return await Language.load(patch ? patch(readFileSync(wasmPath)) : wasmPath);
    } catch (error) {
      // try next path
      noteSuppressedError("language-parser.loadLanguage", error, "probe");
    }
  }
  throw new Error(`Could not find WASM for language: ${langName}`);
}

const GRAMMAR_QUERIES: Readonly<Record<string, string>> = {
  javascript: javascriptQuery,
  typescript: typescriptQuery,
  tsx: typescriptQuery,
  python: pythonQuery,
  rust: rustQuery,
  go: goQuery,
  cpp: cppQuery,
  c: cQuery,
  c_sharp: csharpQuery,
  ruby: rubyQuery,
  java: javaQuery,
  php: phpQuery,
  swift: swiftQuery,
  kotlin: kotlinQuery
};

function extensionConfig(ext: string): { langName: string; queryText: string } | null {
  const grammar = sourceLanguageForExtension(ext)?.grammar;
  const queryText = grammar ? GRAMMAR_QUERIES[grammar] : undefined;
  return grammar && queryText ? { langName: grammar, queryText } : null;
}

export function isSupportedSymbolExtension(ext: string): boolean {
  return extensionConfig(ext) !== null;
}

function compileQuery(language: Language, queryText: string): Query | null {
  try {
    return new Query(language, queryText);
  } catch (error) {
    noteSuppressedError("language-parser.compileQuery", error, "probe");
    return null;
  }
}

async function languageFor(
  langName: string,
  patch?: (wasm: Uint8Array) => Uint8Array
): Promise<Language> {
  const key = languageCacheKey(langName, patch);
  let loading = languageCache.get(key);
  if (!loading) {
    loading = loadLanguage(langName, patch).catch((error: unknown) => {
      // A failed load is retried by the next caller, not cached.
      languageCache.delete(key);
      throw error;
    });
    languageCache.set(key, loading);
  }
  return loading;
}

/** A patched and an unpatched binary of one grammar are different languages. */
function languageCacheKey(langName: string, patch?: (wasm: Uint8Array) => Uint8Array): string {
  if (!patch) return langName;
  let id = patchIds.get(patch);
  if (id === undefined) patchIds.set(patch, (id = nextPatchId++));
  return `${langName}#patch${id}`;
}

function parserFor(langName: string, language: Language): Parser {
  let parser = parserCache.get(langName);
  if (!parser) {
    parser = new Parser();
    parser.setLanguage(language);
    parserCache.set(langName, parser);
  }
  return parser;
}

/**
 * A grammar that has no source-file extension (shell), on the same WASM
 * runtime as the symbol parsers. `patch` rewrites the grammar binary before it
 * loads.
 */
export async function loadGrammarLanguage(
  langName: string,
  patch?: (wasm: Uint8Array) => Uint8Array
): Promise<Language> {
  await initializeParser();
  return languageFor(langName, patch);
}

export async function loadRequiredLanguageParsers(
  filesToParse: string[]
): Promise<LanguageParserMap> {
  const configured = [
    ...new Set(filesToParse.map((file) => path.extname(file).toLowerCase().slice(1)))
  ].flatMap((ext) => {
    const config = extensionConfig(ext);
    return config ? [{ ext, ...config }] : [];
  });
  const parsers: LanguageParserMap = {};
  // The WASM runtime reserves its whole heap on init: start it only for a file a grammar parses.
  if (configured.length === 0) return parsers;
  await initializeParser();
  for (const { ext, langName, queryText } of configured) {
    const language = await languageFor(langName);

    const queryCacheKey = `${langName}:${queryText}`;
    if (!queryCache.has(queryCacheKey)) {
      queryCache.set(queryCacheKey, compileQuery(language, queryText));
    }
    const query = queryCache.get(queryCacheKey) ?? null;

    parsers[ext] = { parser: parserFor(langName, language), query };
  }
  return parsers;
}

/** Reset parser state — for tests only. */
export function resetLanguageParserCacheForTests(): void {
  isParserInitialized = false;
  initializationPromise = null;
  for (const parser of parserCache.values()) parser.delete();
  parserCache.clear();
  languageCache.clear();
  queryCache.clear();
}
