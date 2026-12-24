/** Normalize URLs for redirect equality checks (trailing slash, hash). */
export function normalizeUrlForComparison(raw: string): string {
  try {
    const parsed = new URL(raw);
    parsed.hash = "";
    let pathname = parsed.pathname;
    if (pathname.length > 1 && pathname.endsWith("/")) {
      pathname = pathname.slice(0, -1);
    }
    parsed.pathname = pathname;
    return parsed.toString();
  } catch {
    return raw.trim();
  }
}

const TRACKING_PARAM_RE =
  /^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|msclkid|yclid|mc_cid|mc_eid|igshid|_hsenc|_hsmi|ref_src|spm)$/i;

/**
 * Identity key of a source page: one page reached as http/https, with or
 * without `www.`, a trailing slash, a fragment or tracking parameters is one
 * source. A key, not a URL to fetch — fetch the original.
 */
export function canonicalSourceKey(raw: string): string {
  try {
    const parsed = new URL(raw.trim());
    parsed.protocol = "https:";
    parsed.hostname = parsed.hostname.toLowerCase().replace(/^www\./, "");
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_PARAM_RE.test(key)) parsed.searchParams.delete(key);
    }
    return normalizeUrlForComparison(parsed.toString());
  } catch {
    return raw.trim();
  }
}

/** Second-level labels under which registrations sit one level deeper (example.co.uk). */
const NESTED_SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "gov", "edu", "or", "ne"]);

/**
 * Site a source belongs to (registrable domain, approximated without a public
 * suffix list): `blog.example.com` and `www.example.com` are one site.
 */
export function sourceSiteKey(raw: string): string {
  try {
    const labels = new URL(raw.trim()).hostname
      .toLowerCase()
      .replace(/^www\./, "")
      .split(".");
    if (labels.length <= 2) return labels.join(".");
    const tld = labels[labels.length - 1]!;
    const second = labels[labels.length - 2]!;
    const take = tld.length === 2 && NESTED_SECOND_LEVEL.has(second) ? 3 : 2;
    return labels.slice(-take).join(".");
  } catch {
    return raw.trim().toLowerCase();
  }
}
