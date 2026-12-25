/**
 * Source facts the integration check compares: top-level bindings and IIFE modules of
 * scripts, member calls, DOM ids and the local references of an HTML page.
 */
import { stripComments } from "../../utils/source-lexer.js";
import { resolveHtmlLocalRef } from "../reference-coherence.js";

export interface HtmlLocalRef {
  kind: "script" | "stylesheet";
  raw: string;
  relPath: string;
}

export const ARROW_IIFE_RE =
  /\b(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*=\s*\(\s*(?:async\s*)?\(\)\s*=>/g;

/** Classic pattern: `var FooModule = (function() { ... })();` */
export const CLASSIC_IIFE_RE =
  /\b(?:const|let|var)\s+([A-Z][A-Za-z0-9_]*)\s*=\s*\(\s*function\s*\([^)]*\)\s*\{/g;

export const MEMBER_CALL_RE = /\b([A-Z][A-Za-z0-9_]*)\.([A-Za-z_$][\w$]*)\s*\(/g;

export const BUILTIN_GLOBALS = new Set([
  "Array",
  "Boolean",
  "Date",
  "Error",
  "JSON",
  "Map",
  "Math",
  "Object",
  "Promise",
  "Proxy",
  "Reflect",
  "RegExp",
  "Set",
  "String",
  "Symbol",
  "WeakMap",
  "WeakSet"
]);

export const BOOT_EXPORT_RE = /^(init|boot|setup|start|register|connect|mount)$/i;

/** Top-level binding names that are ambient in browsers / not agent-authored. */
export const AMBIENT_TOP_LEVEL = new Set([
  ...BUILTIN_GLOBALS,
  "window",
  "document",
  "console",
  "globalThis",
  "navigator",
  "location",
  "localStorage",
  "sessionStorage",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "setTimeout",
  "setInterval",
  "clearTimeout",
  "clearInterval",
  "fetch",
  "URL",
  "Image",
  "Audio",
  "Event",
  "CustomEvent"
]);

/**
 * Heuristic top-level binding extractor for vanilla multi-script HTML apps.
 * Indented lines are treated as nested (not top-level). This catches the class
 * "same const/let/var/function/class declared in two HTML-linked scripts" —
 * the inline+modular collision that breaks one shared global scope.
 */
export function detectTopLevelBindings(content: string): string[] {
  const stripped = stripComments(content);
  const names = new Set<string>();
  for (const line of stripped.split(/\n/)) {
    if (/^\s/.test(line)) continue;
    const trimmed = line.trim();
    if (!trimmed) continue;
    let match = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/.exec(trimmed);
    if (match?.[1]) {
      names.add(match[1]);
      continue;
    }
    match = /^(?:export\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/.exec(trimmed);
    if (match?.[1]) {
      names.add(match[1]);
      continue;
    }
    match = /^(?:export\s+)?class\s+([A-Za-z_$][\w$]*)\b/.exec(trimmed);
    if (match?.[1]) {
      names.add(match[1]);
    }
  }
  return [...names].filter((name) => !AMBIENT_TOP_LEVEL.has(name));
}

export function findDuplicateBindingsAcrossScripts(
  scriptBindings: Array<{ file: string; bindings: string[] }>
): Array<{ name: string; files: string[] }> {
  const owners = new Map<string, string[]>();
  for (const { file, bindings } of scriptBindings) {
    for (const name of bindings) {
      const list = owners.get(name) ?? [];
      if (!list.includes(file)) list.push(file);
      owners.set(name, list);
    }
  }
  return [...owners.entries()]
    .filter(([, files]) => files.length > 1)
    .map(([name, files]) => ({ name, files }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Element ids declared in static HTML markup. */
export function extractHtmlElementIds(html: string): string[] {
  const ids = new Set<string>();
  for (const match of html.matchAll(/\bid\s*=\s*["']([^"']+)["']/gi)) {
    const id = match[1]?.trim();
    if (id) ids.add(id);
  }
  return [...ids];
}

/**
 * Element ids that JS creates or assigns (innerHTML/templates, .id =, setAttribute).
 * Intersection with HTML ids = dual ownership (static markup + runtime recreate).
 */
export function extractJsCreatedDomIds(js: string): string[] {
  const ids = new Set<string>();
  const stripped = stripComments(js);
  for (const match of stripped.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) {
    const id = match[1]?.trim();
    if (id) ids.add(id);
  }
  for (const match of stripped.matchAll(/\.id\s*=\s*["']([^"']+)["']/g)) {
    const id = match[1]?.trim();
    if (id) ids.add(id);
  }
  for (const match of stripped.matchAll(
    /setAttribute\s*\(\s*["']id["']\s*,\s*["']([^"']+)["']\s*\)/g
  )) {
    const id = match[1]?.trim();
    if (id) ids.add(id);
  }
  return [...ids];
}

export function findDualDomIdOwnership(htmlIds: string[], jsCreatedIds: string[]): string[] {
  const created = new Set(jsCreatedIds);
  return htmlIds.filter((id) => created.has(id)).sort();
}

export function parseReturnExports(content: string): Set<string> {
  const exports = new Set<string>();
  const stripped = stripComments(content);
  for (const match of stripped.matchAll(/return\s*\{([^}]*)\}/g)) {
    const body = match[1] ?? "";
    for (const part of body.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const name = trimmed.split(/\s*:\s*/)[0]?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) exports.add(name);
    }
  }
  return exports;
}

export function detectGlobalModules(content: string): string[] {
  const names = new Set<string>();
  const stripped = stripComments(content);
  for (const pattern of [ARROW_IIFE_RE, CLASSIC_IIFE_RE]) {
    for (const match of stripped.matchAll(pattern)) {
      const name = match[1];
      if (name) names.add(name);
    }
  }
  return [...names];
}

export function collectMemberCalls(content: string): Map<string, Set<string>> {
  const calls = new Map<string, Set<string>>();
  const stripped = stripComments(content);
  for (const match of stripped.matchAll(MEMBER_CALL_RE)) {
    const globalName = match[1];
    const method = match[2];
    if (!globalName || !method || BUILTIN_GLOBALS.has(globalName)) continue;
    if (!calls.has(globalName)) calls.set(globalName, new Set());
    calls.get(globalName)!.add(method);
  }
  return calls;
}

export function parseHtmlLocalRefs(
  html: string,
  htmlDir: string,
  workspaceRoot: string
): HtmlLocalRef[] {
  const refs: HtmlLocalRef[] = [];
  const seen = new Set<string>();
  const pushRef = (kind: HtmlLocalRef["kind"], raw: string): void => {
    const relPath = resolveHtmlLocalRef(raw, htmlDir, workspaceRoot);
    if (!relPath) return;
    const key = `${kind}:${relPath}`;
    if (seen.has(key)) return;
    seen.add(key);
    refs.push({ kind, raw, relPath });
  };
  for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    pushRef("script", raw);
  }
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0] ?? "";
    if (!/\brel=["']stylesheet["']/i.test(tag)) continue;
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1]?.trim();
    if (href) pushRef("stylesheet", href);
  }
  return refs;
}

/** Bodies of `<script type="module">` elements without `src` (inline modules). */
export function inlineModuleScriptBodies(html: string): string[] {
  const bodies: string[] = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const attrs = match[1] ?? "";
    if (!/\btype=["']module["']/i.test(attrs) || /\bsrc=/i.test(attrs)) continue;
    const body = match[2] ?? "";
    if (body.trim()) bodies.push(body);
  }
  return bodies;
}
