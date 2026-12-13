/** Which structural checks apply to a path: file-kind patterns and comment syntax. */

export const TS_JS_RE = /\.(?:[cm]?[jt]sx?)$/i;

export const JSON_RE = /\.json$/i;

export const MARKUP_RE = /\.(?:html?|xhtml|xml|svg)$/i;

export const STYLE_RE = /\.(?:css|scss|sass|less)$/i;

export const CODE_BALANCE_RE =
  /\.(?:py|pyw|rb|php|rs|go|java|kt|kts|swift|c|cc|cpp|cxx|m|mm|h|hh|hpp|cs|scala|sh|bash|zsh|fish|sql|r|lua|dart|ex|exs|erl|hrl|clj|cljs|fs|fsx)$/i;

/** OOXML containers: binary ZIPs that a text write corrupts. */
export const OFFICE_CONTAINER_RE = /\.(?:docx|xlsx|pptx)$/i;

export function hasHashComments(relativePath: string): boolean {
  return /\.(?:py|pyw|rb|sh|bash|zsh|fish|yaml|yml|toml|ini|r)$/i.test(relativePath);
}

export function hasDashComments(relativePath: string): boolean {
  return /\.(?:sql|lua|hs|elm)$/i.test(relativePath);
}
