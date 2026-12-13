/**
 * Licence policy for everything that ships: parses SPDX expressions and decides
 * which ids need the owner's eyes. It does not rule on legal questions; a flagged
 * id is listed with what it demands (`third-party-policy.json` -> `reviewed`).
 */
import { readFileSync } from "node:fs";

const POLICY_URL = new URL("./third-party-policy.json", import.meta.url);

export function loadPolicy() {
  return JSON.parse(readFileSync(POLICY_URL, "utf8"));
}

/** Cargo's legacy `A/B` means `A OR B`; some manifests write lower-case operators. */
function tokenize(expression) {
  const text = expression.replace(/\//g, " OR ");
  return (text.match(/\(|\)|[^\s()]+/g) ?? []).map((token) =>
    /^(and|or|with)$/i.test(token) ? token.toUpperCase() : token
  );
}

/**
 * Evaluate an SPDX expression against an allowlist. An OR passes when one branch
 * passes (the licensee picks it); an AND needs every branch; `X WITH exception`
 * counts as X. `offending` lists the ids that kept the expression from passing.
 */
export function evaluateLicense(expression, allowed) {
  if (typeof expression !== "string" || expression.trim() === "") {
    return { ok: false, offending: ["UNKNOWN"] };
  }
  const tokens = tokenize(expression);
  const allow = new Set(allowed.map((id) => id.toLowerCase()));
  let pos = 0;
  const parseOr = () => {
    const parts = [parseAnd()];
    while (tokens[pos] === "OR") {
      pos += 1;
      parts.push(parseAnd());
    }
    return parts.some((part) => part.ok)
      ? { ok: true, offending: [] }
      : { ok: false, offending: parts.flatMap((part) => part.offending) };
  };
  const parseAnd = () => {
    const parts = [parseAtom()];
    while (tokens[pos] === "AND") {
      pos += 1;
      parts.push(parseAtom());
    }
    return {
      ok: parts.every((part) => part.ok),
      offending: parts.flatMap((part) => part.offending)
    };
  };
  const parseAtom = () => {
    const token = tokens[pos];
    pos += 1;
    if (token === "(") {
      const inner = parseOr();
      pos += 1;
      return inner;
    }
    if (token === undefined || token === ")") return { ok: false, offending: ["UNKNOWN"] };
    if (tokens[pos] === "WITH") pos += 2;
    return allow.has(token.toLowerCase())
      ? { ok: true, offending: [] }
      : { ok: false, offending: [token] };
  };
  const result = parseOr();
  return pos < tokens.length ? { ok: false, offending: [...result.offending, "UNPARSED"] } : result;
}

/** Whole-name match, or a trailing `*` prefix match. */
function nameMatches(pattern, name) {
  return pattern.endsWith("*") ? name.startsWith(pattern.slice(0, -1)) : pattern === name;
}

/** The reviewed row that covers a flagged component, if any (name + exact licence string). */
export function reviewedRow(policy, name, license) {
  return policy.reviewed.find((row) => row.license === license && nameMatches(row.name, name));
}

/** Families the owner asked to see by name; everything else non-allowed is custom or unknown. */
export function licenseFamily(id) {
  if (/^(a?gpl|lgpl|sspl|eupl|cc-by-sa)/i.test(id)) return "copyleft";
  if (id === "UNKNOWN" || id === "UNPARSED") return "unknown";
  return "custom";
}
