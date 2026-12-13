/**
 * The address bar's search engines: what a typed phrase that is not an address
 * opens (user navigation only, see `normalizeBrowserPaneUrl`). Clients list the
 * ids and names in their pickers and store the chosen id plus, for `custom`,
 * the user's template; this module is the only judge of both.
 */

const PLACEHOLDER_RE = /%s|\{searchTerms\}/g;

export interface BrowserSearchEngine {
  id: string;
  /** A proper noun: shown as is in every language. */
  name: string;
  /** Absent for `custom`, whose template is the user's. */
  template?: string;
}

export const BROWSER_SEARCH_ENGINES: readonly BrowserSearchEngine[] = [
  { id: "duckduckgo", name: "DuckDuckGo", template: "https://duckduckgo.com/?q=%s" },
  { id: "google", name: "Google", template: "https://www.google.com/search?q=%s" },
  { id: "bing", name: "Bing", template: "https://www.bing.com/search?q=%s" },
  { id: "brave", name: "Brave Search", template: "https://search.brave.com/search?q=%s" },
  { id: "ecosia", name: "Ecosia", template: "https://www.ecosia.org/search?q=%s" },
  { id: "startpage", name: "Startpage", template: "https://www.startpage.com/do/search?q=%s" },
  { id: "qwant", name: "Qwant", template: "https://www.qwant.com/?q=%s" },
  { id: "kagi", name: "Kagi", template: "https://kagi.com/search?q=%s" },
  { id: "yahoo", name: "Yahoo", template: "https://search.yahoo.com/search?p=%s" },
  { id: "yandex", name: "Yandex", template: "https://yandex.com/search/?text=%s" },
  { id: "baidu", name: "Baidu", template: "https://www.baidu.com/s?wd=%s" },
  { id: "mojeek", name: "Mojeek", template: "https://www.mojeek.com/search?q=%s" },
  { id: "custom", name: "Custom" }
];

export const DEFAULT_BROWSER_SEARCH_ENGINE = "duckduckgo";

const DEFAULT_TEMPLATE =
  BROWSER_SEARCH_ENGINES.find((engine) => engine.id === DEFAULT_BROWSER_SEARCH_ENGINE)?.template ??
  "https://duckduckgo.com/?q=%s";

function isUsableCustomTemplate(template: string): boolean {
  PLACEHOLDER_RE.lastIndex = 0;
  if (!PLACEHOLDER_RE.test(template)) return false;
  const probe = template.replace(PLACEHOLDER_RE, "x");
  if (!URL.canParse(probe)) return false;
  const { protocol } = new URL(probe);
  return protocol === "http:" || protocol === "https:";
}

/**
 * The template for the chosen engine. An unknown id, and `custom` with an empty
 * or unusable template (not http(s), no placeholder), fall back to the default
 * engine rather than leaving the address bar without a search.
 */
export function resolveBrowserSearchTemplate(
  engineId: string | undefined,
  customUrl: string | undefined
): string {
  if (engineId === "custom") {
    const custom = customUrl?.trim() ?? "";
    return isUsableCustomTemplate(custom) ? custom : DEFAULT_TEMPLATE;
  }
  return (
    BROWSER_SEARCH_ENGINES.find((engine) => engine.id === engineId)?.template ?? DEFAULT_TEMPLATE
  );
}

/** The template with `query` URL-encoded in place of every placeholder. */
export function browserSearchUrl(template: string, query: string): string {
  const encoded = encodeURIComponent(query);
  return template.replace(PLACEHOLDER_RE, () => encoded);
}
