/** Language-tag helpers shared by string tables and document writers. */

const RTL_LANGUAGES = new Set(["ar", "he", "fa", "ur", "ps", "sd", "yi", "dv", "ug", "ckb"]);

/** Right-to-left base language (`ar`, `he`, `fa`, …). */
export function isRtlLanguage(lang: string): boolean {
  return RTL_LANGUAGES.has(lang.split("-")[0]!.toLowerCase());
}

/** A script subtag (`Hans`, `Hant`) decides the Chinese variant; a region (`TW`, `HK`, `MO`) only when no script is given. */
function chineseTableKey(subtags: readonly string[]): "zh" | "zh-Hant" {
  const script = subtags.find((subtag) => /^[A-Za-z]{4}$/.test(subtag))?.toLowerCase();
  if (script) return script === "hant" ? "zh-Hant" : "zh";
  const region = subtags.find((subtag) => /^[A-Za-z]{2}$/.test(subtag))?.toLowerCase();
  return region === "tw" || region === "hk" || region === "mo" ? "zh-Hant" : "zh";
}

/**
 * Language aliases → key of a string table (`no`/`nn` read Bokmål, Traditional
 * Chinese → `zh-Hant`, by script subtag first, else region).
 */
export function languageTableKey(
  locale: string,
  rows: Readonly<Record<string, unknown>>
): string | undefined {
  const [language = "", ...rest] = locale.split("-");
  const base = language.toLowerCase();
  if (base === "zh") return chineseTableKey(rest);
  if (base === "no" || base === "nn") return "nb";
  return rows[base] ? base : undefined;
}
