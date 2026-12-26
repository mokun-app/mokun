import { describe, expect, it } from "vitest";

import { claudeRestrictionFamily, claudeToolFamily } from "../skills/skill-tool-vocabulary-map.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { TOOL_URL_ARGUMENTS } from "../tools/tool-arg-targets.js";
import { FILE_WRITE_TOOLS } from "../tools/tool-effects.js";
import {
  EXTERNAL_READ_ARGUMENTS,
  PATH_NAMED_NON_PATH_ARGUMENTS,
  permissionPathArgumentKeys,
  TOOL_PERMISSION_PATH_ARGUMENTS
} from "../tools/tool-effects-path-arguments.js";
import { READ_TARGET_ARGUMENTS } from "../tools/tool-effects-read-targets.js";
import {
  evaluatePermissionRules,
  extractPermissionFacts,
  type ParsedPermissionRule
} from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";

const ROOT = "/work/space";

function rules(deny: string[], allow: string[] = []): ParsedPermissionRule[] {
  return [
    ...deny.map((raw) => parsePermissionRule(raw, "deny", "user")),
    ...allow.map((raw) => parsePermissionRule(raw, "allow", "user"))
  ].filter((rule): rule is ParsedPermissionRule => rule !== undefined);
}

function decide(set: ParsedPermissionRule[], tool: string, args: Record<string, unknown>) {
  return evaluatePermissionRules(set, extractPermissionFacts(tool, args), ROOT, "linux")?.decision;
}

const EVIL = "https://evil.example/x";
const GOOD = "https://ok.example/a";

describe("URL targets of a call reach the permission facts", () => {
  const set = rules(["WebFetch(domain:evil.example)"], ["WebFetch(domain:ok.example)"]);

  for (const [tool, keys] of Object.entries(TOOL_URL_ARGUMENTS)) {
    for (const key of keys) {
      const spellings: Array<[string, unknown]> = [
        ["a string", EVIL],
        ["an array", [EVIL]],
        ["a stringified array", JSON.stringify([EVIL])],
        ["a bare array of two", [GOOD, EVIL]]
      ];
      // The handler reads compare_to as one string only.
      const stringOnly = tool === "workspace_browser_verify" && key === "compare_to";
      for (const [label, value] of stringOnly ? spellings.slice(0, 1) : spellings) {
        it(`${tool}.${key} as ${label} is judged`, () => {
          expect(decide(set, tool, { [key]: value })).toBe("deny");
        });
      }
    }
  }

  it("denies when only the second of several arguments is the denied page", () => {
    expect(decide(set, "web_fetch", { url: GOOD, urls: [EVIL] })).toBe("deny");
    expect(decide(set, "web_fetch", { url: GOOD, urls: JSON.stringify([EVIL]) })).toBe("deny");
  });

  it("allows only when every page is covered", () => {
    expect(decide(set, "web_fetch", { url: GOOD, urls: [GOOD] })).toBe("allow");
    expect(decide(set, "web_fetch", { url: GOOD, urls: ["https://other.example/"] })).toBe(
      undefined
    );
  });

  it("fails closed on an address that cannot be read", () => {
    expect(decide(set, "web_fetch", { urls: ["http://%zz"] })).toBe("deny");
    expect(decide(set, "web_fetch", { url: { href: EVIL } })).toBe("deny");
    expect(
      decide(rules([], ["WebFetch(domain:ok.example)"]), "web_fetch", { urls: ["http://%zz"] })
    ).toBe(undefined);
  });

  it("every schema property that names a URL on a builtin is declared or exempt", () => {
    // Tools that poll or open a local page, not a fetch of a remote one.
    const exempt = new Set(["shell_task.url", "shell_wait.url", "browser.url"]);
    // Properties whose description speaks of a URL or http(s) page, whatever the key is called;
    // reviewed non-fetches are listed with the reason.
    const describedExempt: Record<string, string> = {
      "web_search.similar_to": "an anchor for the search backend, never fetched by the harness",
      "deep_research.similar_to": "an anchor for the search backend, never fetched by the harness",
      "workspace_search_structural.pattern": "a code pattern that mentions URLs as an example",
      "shell_task.wait_for": "a readiness text or local port wait, not a fetch",
      "shell_wait.wait_for": "a readiness text or local port wait, not a fetch",
      "create_inline_widget.items": "display items that may carry links, none fetched",
      "web_fetch.crawl_same_host": "a flag on the crawl; the pages are judged per hop",
      "download_file.path": "the save path; the page is judged through download_file.url"
    };
    const missing: string[] = [];
    for (const tool of BUILTIN_TOOLS) {
      const name = tool.function.name;
      const properties =
        (tool.function.parameters as { properties?: Record<string, { description?: unknown }> })
          .properties ?? {};
      for (const [key, schema] of Object.entries(properties)) {
        const description = typeof schema?.description === "string" ? schema.description : "";
        const named = /^(url|urls|.*_url|.*_urls)$/u.test(key);
        const described = /\burls?\b|https?:/iu.test(description);
        if (!named && !described) continue;
        const id = `${name}.${key}`;
        if (TOOL_URL_ARGUMENTS[name]?.includes(key) || exempt.has(id) || id in describedExempt) {
          continue;
        }
        missing.push(id);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe("Edit / Write rules restrict every tool that writes files", () => {
  // Writers that no Edit / Write rule can judge, with the reason.
  const EXEMPT: Record<string, string> = {};

  it("covers every writesFiles tool in the restriction family", () => {
    for (const family of ["Edit", "Write", "MultiEdit", "NotebookEdit"]) {
      const covered = new Set(claudeRestrictionFamily(family));
      const missing = [...FILE_WRITE_TOOLS].filter((tool) => !covered.has(tool) && !EXEMPT[tool]);
      expect(missing, family).toEqual([]);
    }
  });

  it("denies a path argument of each writer under a Write(dir/**) rule", () => {
    const set = rules(["Write(secrets/**)"]);
    const pathName =
      /^(?!max_|min_)(.*_)?(path|paths|file|files|dir|directory|folder|from|to|dest|destination|target|output_file)$/u;
    const gaps: string[] = [];
    for (const tool of BUILTIN_TOOLS) {
      const name = tool.function.name;
      if (!FILE_WRITE_TOOLS.has(name) || EXEMPT[name]) continue;
      const props = Object.keys(
        (tool.function.parameters as { properties?: Record<string, unknown> }).properties ?? {}
      );
      for (const key of props.filter((k) => pathName.test(k))) {
        if (decide(set, name, { [key]: "secrets/a" }) !== "deny") gaps.push(`${name}.${key}`);
      }
    }
    expect(gaps).toEqual([]);
  });

  it("denies the concrete bypasses", () => {
    const set = rules(["Write(secrets/**)", "NotebookEdit(nb/**)"]);
    expect(decide(set, "download_file", { url: GOOD, path: "secrets/x" })).toBe("deny");
    expect(decide(set, "notebook_edit", { path: "nb/a.ipynb" })).toBe("deny");
    expect(decide(set, "create_document", { path: "secrets/a.docx" })).toBe("deny");
  });

  it("does not widen an allow grant to the other writers", () => {
    const set = rules([], ["Write"]);
    expect(decide(set, "workspace_create", { path: "a.txt" })).toBe("allow");
    expect(decide(set, "download_file", { url: GOOD, path: "a.bin" })).toBe(undefined);
    expect(claudeToolFamily("Write")).not.toContain("download_file");
  });
});

describe("Read rules restrict every non-writing tool that takes a path", () => {
  // Path-bearing tools no Read rule can judge, with the reason.
  // Shell tools: a `Bash` rule owns them; their path is a working folder.
  const EXEMPT: Record<string, string> = {};
  const pathName =
    /^(?!max_|min_)(.*_)?(path|paths|file|files|dir|directory|folder|source_image_path|html_path|template)$/u;

  it("denies a path argument of each reader under a Read(dir/**) rule", () => {
    const set = rules(["Read(secrets/**)"]);
    const gaps: string[] = [];
    for (const tool of BUILTIN_TOOLS) {
      const name = tool.function.name;
      if (FILE_WRITE_TOOLS.has(name) || claudeToolFamily("Bash")?.includes(name) || EXEMPT[name])
        continue;
      const props = Object.keys(
        (tool.function.parameters as { properties?: Record<string, unknown> }).properties ?? {}
      );
      const declared = permissionPathArgumentKeys(name, {});
      const notPaths = new Set(PATH_NAMED_NON_PATH_ARGUMENTS[name] ?? []);
      const readSide = new Set([
        ...(TOOL_PERMISSION_PATH_ARGUMENTS[name] ?? []),
        ...(READ_TARGET_ARGUMENTS[name] ?? []),
        ...(EXTERNAL_READ_ARGUMENTS[name] ?? [])
      ]);
      for (const key of props.filter((k) => declared.has(k) && !notPaths.has(k))) {
        // A writer's own subject paths belong to Edit / Write rules.
        if (FILE_WRITE_TOOLS.has(name) && !readSide.has(key)) continue;
        if (!pathName.test(key) && !/^(from|to|target|ref|inputs|script)$/u.test(key)) continue;
        if (decide(set, name, { [key]: "secrets/a" }) !== "deny") gaps.push(`${name}.${key}`);
      }
    }
    expect(gaps).toEqual([]);
  });

  it("reads paths out of object entries and stringified lists", () => {
    const set = rules(["Read(secrets/**)"]);
    expect(decide(set, "run_analysis", { inputs: [{ path: "secrets/a.csv" }] })).toBe("deny");
    expect(
      decide(set, "run_analysis", { inputs: JSON.stringify([{ path: "secrets/a.csv" }]) })
    ).toBe("deny");
    expect(decide(set, "git", { action: "diff", file: "secrets/a" })).toBe("deny");
  });

  it("does not widen a Read grant", () => {
    expect(claudeToolFamily("Read")).not.toContain("run_analysis");
  });
});
