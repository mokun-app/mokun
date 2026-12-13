/**
 * How the drawing prints a value: its own rule (`formatChartValue`), or the
 * number format code a chart part names (`0.0`, `#,##0`, `0%`, `0.00"€"`) for
 * the plain codes — digits, grouping, percent and quoted text around them.
 */

import type { ChartSpec } from "./chart-spec.js";

export function formatChartValue(value: number, spec: Pick<ChartSpec, "unit" | "locale">): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  const text = new Intl.NumberFormat(spec.locale ?? "en-US", {
    maximumFractionDigits: digits
  }).format(value);
  if (!spec.unit) return text;
  return spec.unit === "%" ? `${text}%` : `${text} ${spec.unit}`;
}

/** `value` printed by an Excel number format code; null for `General`, dates and anything this does not read. */
export function formatByCode(value: number, code: string, locale = "en-US"): string | null {
  const sections = code.split(";");
  const second = value < 0 && sections.length > 1;
  const section = second ? sections[1]! : sections[0]!;
  const shown = second ? -value : value;
  let prefix = "";
  let pattern = "";
  let suffix = "";
  let percent = false;
  const text = (chars: string): void => {
    if (pattern) suffix += chars;
    else prefix += chars;
  };
  for (let i = 0; i < section.length; i++) {
    const c = section[i]!;
    if (c === '"') {
      const end = section.indexOf('"', i + 1);
      text(section.slice(i + 1, end < 0 ? section.length : end));
      i = end < 0 ? section.length : end;
    } else if (c === "[") {
      i = Math.max(i, section.indexOf("]", i));
    } else if (c === "\\" || c === "_" || c === "*") {
      if (c === "\\") text(section[i + 1] ?? "");
      else if (c === "_") text(" ");
      i += 1;
    } else if ("#0?,.".includes(c) && !suffix) {
      pattern += c;
    } else if (c === "%") {
      percent = true;
      suffix += c;
    } else {
      text(c);
    }
  }
  if (!/[0#?]/.test(pattern)) return null;
  const [whole = "", fraction = ""] = pattern.split(".");
  const digits = new Intl.NumberFormat(locale, {
    minimumFractionDigits: (fraction.match(/0/g) ?? []).length,
    maximumFractionDigits: fraction.length,
    useGrouping: whole.includes(",")
  }).format(percent ? shown * 100 : shown);
  return `${prefix}${digits}${suffix}`;
}
