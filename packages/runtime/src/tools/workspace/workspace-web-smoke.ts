import { readFile } from "node:fs/promises";
import path from "node:path";
import { fetch } from "undici";
import { runNodeSyntaxCheck } from "../checks/node-syntax.js";
import {
  parseIntegrationCheckSuccess,
  workspaceIntegrationCheck
} from "./workspace-integration-check.js";
import {
  extractRelativeImportSpecifiers,
  resolveHtmlLocalRef,
  resolveRelativeImportOnDisk
} from "../reference-coherence.js";
import {
  buildStaticPageUrl,
  detectHtmlEntry,
  resolveStaticPageRoot
} from "./workspace-static-serve.js";
import { startStaticServer, type StaticServer } from "./workspace-static-server.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

import { truncate } from "../../utils/text-utils.js";
export interface WorkspaceWebSmokeOptions {
  workspaceRoot: string;
  /** Relative path to index.html (auto-detected when omitted). */
  htmlPath?: string;
  paths?: string[];
  timeoutMs?: number;
  /** Granted folders a page may be checked in by absolute path (project library, working folder). */
  grantRoots?: readonly string[];
}

const SMOKE_TIMEOUT_MS = 8_000;

function parseHtmlScriptRefs(html: string, htmlDirAbs: string, workspaceRoot: string): string[] {
  const scripts: string[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
    const src = match[1];
    if (!src) continue;
    const rel = resolveHtmlLocalRef(src, htmlDirAbs, workspaceRoot);
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);
    scripts.push(rel);
  }
  return scripts;
}

/** Follow relative ESM imports so node-syntax covers the graph, not only HTML src. */
async function collectLinkedScripts(workspaceRoot: string, entryRels: string[]): Promise<string[]> {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const queue = [...entryRels];
  while (queue.length > 0) {
    const rel = queue.shift()!;
    const key = rel.replace(/\\/g, "/");
    if (seen.has(key)) continue;
    seen.add(key);
    if (/\.m?js$/i.test(key)) ordered.push(key);
    let content: string;
    try {
      content = await readFile(path.join(workspaceRoot, rel), "utf8");
    } catch (error) {
      noteSuppressedError("workspace-web-smoke.collectLinkedScripts", error, "probe");
      continue;
    }
    for (const spec of extractRelativeImportSpecifiers(content)) {
      const resolved = await resolveRelativeImportOnDisk(workspaceRoot, rel, spec);
      if (resolved) queue.push(resolved);
    }
  }
  return ordered;
}

/** Serves the page once and fetches it: the check, and the port it was served on. */
async function runHttpSmoke(
  entry: { htmlPath: string; serveDir: string },
  scriptCount: number,
  timeoutMs: number
): Promise<{ port: number | null; check: { check: string; success: boolean; output: string } }> {
  const { htmlPath, serveDir } = entry;
  let server: StaticServer | null = null;
  let startError = "";
  try {
    server = await startStaticServer(serveDir);
  } catch (error) {
    startError = unknownErrorMessage(error);
  }
  if (!server) {
    return {
      port: null,
      check: {
        check: "http-smoke",
        success: false,
        output: `Failed to start the ephemeral static server (${startError}) — rerun this smoke check instead of manual server loops.`
      }
    };
  }
  const { port } = server;
  try {
    const url = buildStaticPageUrl(server.port, htmlPath);
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    const body = await res.text();
    // A page without scripts is a valid deliverable; script health is node-syntax's job.
    const httpDetail = `GET ${url} → ${res.status}, ${body.length} bytes, ${scriptCount} script ref(s)`;
    return { port, check: { check: "http-smoke", success: res.ok, output: httpDetail } };
  } catch (error) {
    return {
      port,
      check: { check: "http-smoke", success: false, output: unknownErrorMessage(error) }
    };
  } finally {
    await server.close();
  }
}

/**
 * One-shot static HTML smoke: integration check, node --check on scripts,
 * ephemeral local server, HTTP fetch. Avoids agent loops killing/restarting servers.
 */
export async function workspaceWebSmoke(options: WorkspaceWebSmokeOptions): Promise<string> {
  const timeoutMs = options.timeoutMs ?? SMOKE_TIMEOUT_MS;
  const changedHtmlPath = options.paths?.find((p) => /\.html?$/i.test(p.replace(/\\/g, "/")));
  // A page in a grant (project library) is served and checked from its grant folder.
  const page = resolveStaticPageRoot(
    options.workspaceRoot,
    options.htmlPath ?? changedHtmlPath,
    options.grantRoots
  );
  const workspaceRoot = page.root;
  const extraPaths = page.root === options.workspaceRoot ? (options.paths ?? []) : [];

  const entry = await detectHtmlEntry(workspaceRoot, page.htmlPath);
  if (!entry) {
    return JSON.stringify({
      success: false,
      summary:
        "No index.html found (tried index.html, public/index.html, dist/index.html, build/index.html, or */index.html).",
      checks: []
    });
  }

  const htmlAbs = path.join(workspaceRoot, entry.htmlPath);
  const html = await readFile(htmlAbs, "utf8");
  const scriptPaths = await collectLinkedScripts(
    workspaceRoot,
    parseHtmlScriptRefs(html, path.dirname(htmlAbs), workspaceRoot)
  );

  const checks: Array<{ check: string; success: boolean; output: string }> = [];

  const integrationRaw = await workspaceIntegrationCheck(workspaceRoot, {
    paths: [entry.htmlPath, ...scriptPaths, ...extraPaths],
    max_files: 80
  });
  const integrationOk = parseIntegrationCheckSuccess(integrationRaw);
  checks.push({
    check: "integration",
    success: integrationOk,
    output: integrationRaw.slice(0, 1_800)
  });

  const syntax = await runNodeSyntaxCheck(workspaceRoot, scriptPaths);
  const syntaxClaimedOk =
    scriptPaths.length === 0 ? true : syntax.skipped !== true && syntax.success;
  checks.push({
    check: "node-syntax",
    success: syntaxClaimedOk,
    output: truncate(syntax.output, 1_200, "")
  });

  const http = await runHttpSmoke(entry, scriptPaths.length, timeoutMs);
  checks.push(http.check);

  const failures = checks.filter((c) => !c.success);
  const success = failures.length === 0;

  return JSON.stringify({
    success,
    summary: success
      ? `Web smoke passed for ${page.displayPath ?? entry.htmlPath} (integration + syntax + HTTP).`
      : `Web smoke failed: ${failures.map((f) => f.check).join(", ")}.`,
    html_path: page.displayPath ?? entry.htmlPath,
    script_count: scriptPaths.length,
    port: http.port,
    ephemeral_server: true,
    url_reusable: false,
    warning:
      "Ephemeral server was stopped after smoke test. Do NOT navigate to this port via MCP Playwright — use workspace_browser_verify.",
    tip: 'Rerun this smoke check (workspace_verify_project with checks: ["web_smoke"]) instead of repeated shell_exec http.server / lsof / kill loops.',
    checks
  });
}
