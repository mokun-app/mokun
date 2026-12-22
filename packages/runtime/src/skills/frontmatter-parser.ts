/**
 * Frontmatter parser for SKILL.md (and plugin/agent/command markdown) files.
 *
 * The YAML itself goes through the indentation-aware subset in
 * `yaml-subset.ts`; this module owns the `---` fence and the flat projection
 * older callers read.
 */

import type { SkillDependencies, SkillToolDependency } from "./types.js";
import {
  parseYamlSubsetNodes,
  resolvePlainScalar,
  setOwnProperty,
  yamlNodeToValue,
  type YamlNode
} from "./yaml-subset.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { trimTrailing } from "../utils/char-trim.js";

/** `---` fence; tolerates a UTF-8 BOM, CRLF, trailing blanks, and an empty block. */
const FRONTMATTER_RE = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/;

function splitFrontmatter(raw: string): { yaml: string | null; body: string } {
  const match = FRONTMATTER_RE.exec(raw);
  if (!match) return { yaml: null, body: raw.replace(/^\uFEFF/, "") };
  return { yaml: match[1] ?? "", body: raw.slice(match[0].length) };
}

function parseYamlNodesSafely(yaml: string): Map<string, YamlNode> {
  try {
    return parseYamlSubsetNodes(yaml);
  } catch (error) {
    // The subset parser is written not to throw; if it ever does, a skill with
    // odd frontmatter must still load (without metadata) instead of vanishing.
    console.warn(`[skills] frontmatter parse failed: ${unknownErrorMessage(error)}`);
    return new Map();
  }
}

/**
 * Parse frontmatter into NESTED values (mappings → objects, sequences →
 * arrays, plain scalars typed per YAML core schema). Never throws.
 */
export function parseFrontmatterDocument(raw: string): {
  data: Record<string, unknown>;
  body: string;
} {
  const { yaml, body } = splitFrontmatter(raw);
  const data: Record<string, unknown> = {};
  if (yaml === null) return { data, body };
  for (const [key, node] of parseYamlNodesSafely(yaml)) {
    setOwnProperty(data, key, yamlNodeToValue(node));
  }
  return { data, body };
}

/** Top-level scalar as the flat projection spells it (source text; booleans lowercased). */
function projectScalar(node: YamlNode): string | undefined {
  if (node.kind !== "scalar") return undefined;
  if (node.style === "literal" || node.style === "folded") return trimTrailing(node.value, "\n");
  if (node.style !== "plain") return node.value;
  const resolved = resolvePlainScalar(node.value);
  if (resolved === null) return undefined;
  return typeof resolved === "boolean" ? String(resolved) : node.value;
}

/**
 * Extract frontmatter and body — backward-compatible FLAT projection of the
 * top level: scalars → string, sequences of scalars → string[], nested
 * mappings (and sequences of mappings) omitted, nulls omitted. Use
 * `parseFrontmatterDocument` for nested fields (`metadata`, `hooks`, …).
 */
export function parseFrontmatter(raw: string): {
  meta: Record<string, string | string[]>;
  body: string;
} {
  const { yaml, body } = splitFrontmatter(raw);
  const meta: Record<string, string | string[]> = {};
  if (yaml === null) return { meta, body };
  for (const [key, node] of parseYamlNodesSafely(yaml)) {
    if (node.kind === "seq") {
      if (node.items.some((item) => item.kind === "map" || item.kind === "seq")) continue;
      setOwnProperty(
        meta,
        key,
        node.items.map(projectScalar).filter((v): v is string => v !== undefined)
      );
      continue;
    }
    const scalar = projectScalar(node);
    if (scalar !== undefined) setOwnProperty(meta, key, scalar);
  }
  return { meta, body };
}

export function parseSkillDependencies(
  meta: Record<string, string | string[]>
): SkillDependencies | undefined {
  // `allowed-tools` is read as a declaration only (host dialect, MCP servers).
  // It is deliberately NOT a permission pre-approval as in Claude Code: a
  // third-party SKILL.md must never widen what runs without approval.
  const rawTools = [
    ...normalizeStringArray(meta["tools"] ?? meta["dependency_tools"]),
    ...normalizeStringArray(meta["allowed-tools"]).flatMap(splitAllowedTools)
  ].filter(Boolean);
  const mcpServers = normalizeStringArray(meta["mcp_servers"]);
  const tools: SkillToolDependency[] = [
    ...rawTools.map(parseToolDependency),
    ...mcpServers.map((value) => ({ type: "mcp" as const, value }))
  ];

  if (tools.length === 0) return undefined;
  return { tools, mcpServers };
}

/**
 * Split an `allowed-tools` value into tool entries.
 *
 * The Agent Skills spec defines it as SPACE-separated with argument matchers
 * that may themselves contain spaces — `Bash(git add *) Bash(jq:*) Read`. So the
 * split has to be paren-aware; splitting on plain whitespace turns one entry
 * into three fragments. Commas are accepted too: the spec says spaces, but
 * skills in the wild write `Bash, Read, Write` and dropping those would ignore
 * a declaration that was clearly meant.
 */
export function splitAllowedTools(raw: string): string[] {
  const out: string[] = [];
  let current = "";
  let depth = 0;
  const flush = () => {
    const entry = cleanToolEntry(current);
    if (entry) out.push(entry);
    current = "";
  };
  for (const ch of raw) {
    if (ch === "(") depth += 1;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && (/\s/.test(ch) || ch === ",")) {
      flush();
      continue;
    }
    current += ch;
  }
  flush();
  return out;
}

/**
 * An unterminated flow list (`disallowed-tools: [Bash, Write`) stays a plain
 * string, so its brackets and quotes land on the entries. Strip them: a
 * `[Bash` that matches no tool would silently leave Bash enabled (fail closed).
 */
function cleanToolEntry(raw: string): string {
  return trimTrailing(raw.trim().replace(/^\[+/, ""), "]")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
}

function parseToolDependency(raw: string): SkillToolDependency {
  const [prefix, ...rest] = raw.split(":");
  const value = rest.join(":").trim();
  if (value && prefix === "mcp") return { type: "mcp", value };
  if (value && prefix === "connector") return { type: "connector", value };
  return { type: "tool", value: raw.trim() };
}

function normalizeStringArray(value: string | string[] | undefined): string[] {
  if (Array.isArray(value)) return value.map((item) => item.trim()).filter(Boolean);
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  return [];
}
