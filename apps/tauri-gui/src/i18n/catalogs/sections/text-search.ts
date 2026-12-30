/** The Folder panel's search in file contents. */

import type { SectionCatalogs } from "../section.js";

const en = {
  scope: "Search in",
  names: "File names",
  contents: "File contents",
  prompt: "Search in files",
  results: "Matching lines",
  match: "{{name}}, line {{line}}: {{text}}",
  files_one: "{{count}} file",
  files_other: "{{count}} files",
  matches_one: "{{count}} match in {{files}}",
  matches_other: "{{count}} matches in {{files}}",
  firstMatches_one: "The first match, in {{files}}",
  firstMatches_other: "The first {{count}} matches, in {{files}}",
  noMatchesHint: "Try fewer or different characters.",
  failed: "Could not search the files"
} as const;

export const textSearch: SectionCatalogs<typeof en> = {
  en,
  de: {
    scope: "Suchen in",
    names: "Dateinamen",
    contents: "Dateiinhalte",
    prompt: "In Dateien suchen",
    results: "Passende Zeilen",
    match: "{{name}}, Zeile {{line}}: {{text}}",
    files_one: "{{count}} Datei",
    files_other: "{{count}} Dateien",
    matches_one: "{{count}} Treffer in {{files}}",
    matches_other: "{{count}} Treffer in {{files}}",
    firstMatches_one: "Der erste Treffer, in {{files}}",
    firstMatches_other: "Die ersten {{count}} Treffer, in {{files}}",
    noMatchesHint: "Versuche weniger oder andere Zeichen.",
    failed: "Dateien konnten nicht durchsucht werden"
  },
  es: {
    scope: "Buscar en",
    names: "Nombres",
    contents: "Contenido",
    prompt: "Buscar en los archivos",
    results: "Líneas coincidentes",
    match: "{{name}}, línea {{line}}: {{text}}",
    files_one: "{{count}} archivo",
    files_many: "{{count}} de archivos",
    files_other: "{{count}} archivos",
    matches_one: "{{count}} coincidencia en {{files}}",
    matches_many: "{{count}} de coincidencias en {{files}}",
    matches_other: "{{count}} coincidencias en {{files}}",
    firstMatches_one: "La primera coincidencia, en {{files}}",
    firstMatches_many: "Las primeras {{count}} de coincidencias, en {{files}}",
    firstMatches_other: "Las primeras {{count}} coincidencias, en {{files}}",
    noMatchesHint: "Prueba con menos caracteres o con otros.",
    failed: "No se pudo buscar en los archivos"
  },
  fr: {
    scope: "Rechercher dans",
    names: "Noms",
    contents: "Contenu",
    prompt: "Rechercher dans les fichiers",
    results: "Lignes correspondantes",
    match: "{{name}}, ligne {{line}}\u00a0: {{text}}",
    files_one: "{{count}} fichier",
    files_many: "{{count}} de fichiers",
    files_other: "{{count}} fichiers",
    matches_one: "{{count}} résultat dans {{files}}",
    matches_many: "{{count}} de résultats dans {{files}}",
    matches_other: "{{count}} résultats dans {{files}}",
    firstMatches_one: "Le premier résultat, dans {{files}}",
    firstMatches_many: "Les premiers {{count}} de résultats, dans {{files}}",
    firstMatches_other: "Les {{count}} premiers résultats, dans {{files}}",
    noMatchesHint: "Essayez avec moins de caractères ou d’autres caractères.",
    failed: "Impossible de rechercher dans les fichiers"
  },
  ja: {
    scope: "検索対象",
    names: "ファイル名",
    contents: "ファイルの内容",
    prompt: "ファイル内を検索",
    results: "一致した行",
    match: "{{name}}、{{line}} 行目：{{text}}",
    files_other: "{{count}} 個のファイル",
    matches_other: "{{files}}に {{count}} 件の一致",
    firstMatches_other: "{{files}}で最初の {{count}} 件",
    noMatchesHint: "文字を減らすか、別の文字をお試しください。",
    failed: "ファイル内を検索できませんでした"
  },
  "zh-Hans": {
    scope: "搜索范围",
    names: "文件名",
    contents: "文件内容",
    prompt: "在文件中搜索",
    results: "匹配的行",
    match: "{{name}}，第 {{line}} 行：{{text}}",
    files_other: "{{count}} 个文件",
    matches_other: "{{files}}中有 {{count}} 处匹配",
    firstMatches_other: "{{files}}中的前 {{count}} 处匹配",
    noMatchesHint: "请尝试更少或不同的字符。",
    failed: "无法搜索文件内容"
  }
};
