export type {
  FileIndexEntry,
  ParsedDefinition,
  SymbolLocation,
  SymbolRange,
  SymbolReplacement
} from "./types.js";
export {
  isSupportedSymbolExtension,
  loadRequiredLanguageParsers,
  resetLanguageParserCacheForTests
} from "./language-parser.js";
export { parseFileDefinitions } from "./parse-file.js";
export {
  describeFoundSymbols,
  getFileSkeletonAst,
  getSymbolBlock,
  getSymbolRange
} from "./symbol-bridge.js";
export {
  flushSymbolIndexes,
  getIndexedSymbols,
  initializeSymbolIndex,
  reindexSymbolFile
} from "./symbol-index.js";
export {
  applySymbolRename,
  applySymbolReplacements,
  type SymbolEditResult
} from "./symbol-edit.js";
