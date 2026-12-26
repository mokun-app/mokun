/**
 * Grant generalisation: an agent whose user keeps allowing single reads (pages
 * of different sites, files of one folder) is offered the one broader read
 * rule. Reads only — a write or deletion is never generalised. Pure: the host
 * keeps the hits per agent (the ledger) and asks for the suggestions when it
 * lists the agent.
 */

import path from "node:path";

import {
  evaluatePermissionRules,
  extractPermissionFacts,
  WEB_FETCH_RULE
} from "../../permissions/permission-rules.js";
import { parsePermissionRule } from "../../permissions/permission-rule-parse.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { toolCallDeclaredReadOnly } from "../../tools/tool-effects-read-only.js";
import { extractReadPathsFromArgs } from "../../tools/tool-effects-read-targets.js";
import { isRegistrableHost } from "../../utils/public-suffix.js";
import { hostnameOf, literalRulePath } from "./dry-run.js";
import { ruleFolderProblem } from "./folder-scope.js";
import type { AgentGrantSuggestionWire } from "./agents-wire.js";

/**
 * Distinct allowed reads (sites, or files of one folder) before a broader rule is offered.
 * @provenance design
 */
export const SUGGESTION_MIN_DISTINCT = 3;
/**
 * Hits kept per bucket and buckets kept per kind.
 * @provenance cap
 */
const MAX_HITS = 24;

export interface AllowedReadHits {
  /** Hosts of allowed `web_fetch` / `browser` pages. */
  fetch?: string[];
  browser?: string[];
  /** Folder → files read. */
  folders?: Record<string, string[]>;
}

export interface AllowedRead {
  kind: "fetch" | "browser" | "file";
  /** Host for a page, file for a file read. */
  subject: string;
  folder?: string;
}

/** The read an allowed call was, or undefined when it is not a read this module generalises. */
export function classifyAllowedRead(
  toolName: string,
  argumentsJson: string
): AllowedRead | undefined {
  const args = parseNormalizedToolArguments(argumentsJson, { toolName });
  if (toolName === "web_fetch") {
    const host = hostnameOf(args.url);
    return host ? { kind: "fetch", subject: host } : undefined;
  }
  if (toolName === "browser") {
    const facts = extractPermissionFacts(toolName, args);
    const host = hostnameOf(facts.url);
    return host && !facts.textEntry ? { kind: "browser", subject: host } : undefined;
  }
  if (!toolCallDeclaredReadOnly(toolName, argumentsJson)) return undefined;
  const file = extractReadPathsFromArgs(toolName, args)[0];
  if (!file || !path.isAbsolute(file)) return undefined;
  return { kind: "file", subject: file, folder: path.dirname(file).replace(/\\/g, "/") };
}

function add(list: string[] | undefined, value: string): string[] {
  const next = list ?? [];
  return next.includes(value) || next.length >= MAX_HITS ? next : [...next, value];
}

/** The hits plus one allowed read; the same object when nothing changed. */
export function withAllowedRead(hits: AllowedReadHits, read: AllowedRead): AllowedReadHits {
  if (read.kind === "fetch") return { ...hits, fetch: add(hits.fetch, read.subject) };
  if (read.kind === "browser") return { ...hits, browser: add(hits.browser, read.subject) };
  const folder = read.folder ?? "";
  const folders = hits.folders ?? {};
  if (!(folder in folders) && Object.keys(folders).length >= MAX_HITS) return hits;
  return { ...hits, folders: { ...folders, [folder]: add(folders[folder], read.subject) } };
}

function covers(grants: readonly string[], toolName: string, file?: string): boolean {
  const rules = grants.flatMap((grant) => parsePermissionRule(grant, "allow", "session") ?? []);
  const facts = file ? { toolName, paths: [file] } : { toolName };
  return evaluatePermissionRules(rules, facts, "/")?.decision === "allow";
}

export function grantSuggestions(
  hits: AllowedReadHits,
  grants: readonly string[]
): AgentGrantSuggestionWire[] {
  const out: AgentGrantSuggestionWire[] = [];
  // One domain-scoped rule per site: a bare `WebFetch` / `browser` would cover every site.
  const pages: Array<["fetch" | "browser", string]> = [
    ["fetch", WEB_FETCH_RULE],
    ["browser", "browser"]
  ];
  for (const [kind, name] of pages) {
    const hosts = hits[kind] ?? [];
    if (hosts.length < SUGGESTION_MIN_DISTINCT) continue;
    for (const host of hosts) {
      const rule = `${name}(domain:${host})`;
      if (
        grants.includes(rule) ||
        grants.includes(name) ||
        /[\s()]/.test(host) ||
        !isRegistrableHost(host)
      ) {
        continue;
      }
      out.push({ rule, basis: "domains", count: hosts.length, examples: [host] });
    }
  }
  for (const [folder, files] of Object.entries(hits.folders ?? {})) {
    if (files.length < SUGGESTION_MIN_DISTINCT || ruleFolderProblem(folder) !== undefined) continue;
    if (covers(grants, "workspace_read", files[0])) continue;
    out.push({
      rule: `Read(${literalRulePath(folder)}/**)`,
      basis: "folder",
      count: files.length,
      examples: files.slice(0, 3).map((file) => path.basename(file))
    });
  }
  return out;
}
