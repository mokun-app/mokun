import { ENGAGEMENT_METRIC_ORDER } from "../../tools/definitions/handlers/web-tool-handlers.js";

/**
 * Generic feed/card selectors for dynamic browser collection.
 * No social-network brand paths.
 */
export const DYNAMIC_BROWSER_ITEM_SELECTORS = [
  "article",
  "[role='article']",
  "[role='listitem']",
  "a[href*='/status/']",
  "a[href*='/statuses/']",
  "a[href*='/post/']",
  "a[href*='/posts/']",
  "a[href*='/entry/']",
  "a[href*='/item/']",
  "a[href*='/p/']",
  ".post",
  ".status",
  ".card",
  "[class*='post']",
  "[class*='status']"
] as const;

/**
 * Relative permalink path segments common to feed items — not site brands.
 * Kept as a source string so the evaluate script and Node tests stay in sync.
 */
export const DYNAMIC_BROWSER_PERMALINK_RE_SOURCE = String.raw`\/(?:p|posts?|status(?:es)?|entr(?:y|ies)|items?|notes?|permalink)\/`;

/** Page-side helpers: waiting, URL and whitespace cleanup, and counter rows read as metrics. */
const PAGE_VALUE_HELPERS_SCRIPT = `  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const absolute = (value) => {
    try { return value ? new URL(value, location.href).href : undefined; } catch { return undefined; }
  };
  const clean = (value) => (value || "").replace(/\\s+/g, " ").trim();
  // Shared with the static markdown extractor: counts expand k/m suffixes and
  // thousands separators so "1.2k" → 1200.
  const parseNum = (raw) => {
    const s = String(raw).trim().toLowerCase();
    const m = s.match(/^([\\d.,]+)\\s*(k|m|mio|mln|b)?$/);
    if (!m) return NaN;
    let n = Number(m[1].replace(/\\.(?=\\d{3}\\b)/g, "").replace(",", "."));
    if (!isFinite(n)) return NaN;
    if (m[2] === "k") n *= 1e3;
    else if (m[2] === "m" || m[2] === "mio" || m[2] === "mln") n *= 1e6;
    else if (m[2] === "b") n *= 1e9;
    return Math.round(n);
  };
  // Counter rows ("24 0 1") carry no labels in any language: a short run of
  // integer tokens maps onto the shared metric order; the caller's declared
  // schema renames the positions afterwards.
  const metricsFromCounts = (node) => {
    const row = clean(node.innerText || node.textContent || "");
    if (!row || row.length > 60) return {};
    const tokens = row.match(/\\b\\d[\\d.,]*\\s*[kmb]?\\b/gi) || [];
    const nums = tokens.map(parseNum).filter((n) => isFinite(n));
    const metrics = {};
    nums.slice(0, metricOrder.length).forEach((v, i) => { metrics[metricOrder[i]] = v; });
    return metrics;
  };`;

/** Page-side `collect()`: turns the visible feed/card nodes into deduplicated records. */
const PAGE_COLLECT_SCRIPT = `  const seen = new Map();
  // Text weight in Latin-character equivalents (page-side copy of the dense
  // rule in utils/text-segmentation.ts): a Japanese title carries in 12
  // characters what an English one does in 36.
  const weigh = (t) =>
    [...t].reduce(
      (n, c) =>
        n + (/[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}]/u.test(c) ? 3 : 1),
      0
    );
  const selectors = ${JSON.stringify([...DYNAMIC_BROWSER_ITEM_SELECTORS])};
  const permalinkRe = /${DYNAMIC_BROWSER_PERMALINK_RE_SOURCE}/i;
  const collect = () => {
    let nodes = selectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)));
    if (nodes.length < 3) {
      nodes = Array.from(document.querySelectorAll("a[href]")).filter((node) => {
        const href = node.getAttribute("href") || "";
        const text = clean(node.textContent);
        return permalinkRe.test(href) || weigh(text) > 30;
      });
    }
    for (const node of nodes) {
      const link = node.matches?.("a[href]") ? node : node.querySelector?.("a[href]");
      const href = absolute(link?.getAttribute?.("href"));
      const image = node.querySelector?.("img[src]");
      const imageUrl = absolute(image?.getAttribute?.("src"));
      const text = clean(node.innerText || node.textContent || "");
      if (!href && weigh(text) < 25 && !imageUrl) continue;
      const title =
        clean(node.querySelector?.("h1,h2,h3,[class*='title'],[class*='caption']")?.textContent) ||
        clean(link?.textContent) ||
        undefined;
      const key = href || imageUrl || text.slice(0, 180);
      if (!key || seen.has(key)) continue;
      const metrics = metricsFromCounts(node);
      seen.set(key, {
        kind: "dom_item",
        source_url: location.href,
        ...(title ? { title: title.slice(0, 240) } : {}),
        text: (text || title || href || imageUrl || "").slice(0, 2000),
        ...(href ? { url: href } : {}),
        ...(imageUrl ? { image_url: imageUrl } : {}),
        metrics
      });
      if (seen.size >= maxItems) break;
    }
  };`;

/** Page-side run: scroll until full or stable, then return the records. */
const PAGE_SCROLL_AND_REPORT_SCRIPT = `  let lastHeight = -1;
  let stableRounds = 0;
  for (let round = 0; round < 18 && seen.size < maxItems; round++) {
    collect();
    window.scrollTo({ top: document.body.scrollHeight, left: 0, behavior: "instant" });
    await sleep(900);
    collect();
    const height = document.body.scrollHeight;
    if (height === lastHeight) stableRounds += 1;
    else stableRounds = 0;
    lastHeight = height;
    if (stableRounds >= 3) break;
  }
  return {
    url: location.href,
    title: document.title,
    record_count: seen.size,
    records: Array.from(seen.values()).slice(0, maxItems)
  };`;

export function buildDynamicBrowserEvaluateScript(
  maxItems: number,
  metricOrder: readonly string[] = ENGAGEMENT_METRIC_ORDER
): string {
  return `
async () => {
  const maxItems = ${maxItems};
  const metricOrder = ${JSON.stringify([...metricOrder])};
${PAGE_VALUE_HELPERS_SCRIPT}
${PAGE_COLLECT_SCRIPT}

${PAGE_SCROLL_AND_REPORT_SCRIPT}
}`.trim();
}
