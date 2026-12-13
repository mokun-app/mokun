import { readFile } from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../utils/unknown-error.js";
export interface StandaloneHtmlFinding {
  severity: "error" | "warning";
  message: string;
  file: string;
}

function formatMatch(match: RegExpMatchArray): string {
  return match[0].replace(/\s+/g, " ").trim().slice(0, 140);
}

function collectMatches(regex: RegExp, html: string): string[] {
  const matches: string[] = [];
  regex.lastIndex = 0;
  for (const match of html.matchAll(regex)) {
    matches.push(formatMatch(match));
    if (matches.length >= 5) break;
  }
  return matches;
}

const FILE_PROTOCOL_HAZARD_RE =
  /<script\b[^>]*\btype\s*=\s*["']module["'][^>]*>|(?:^|[^\w$])import\s*\(|(?:^|[^\w$])import\s+[^"';]+from\s+["'][^"']+["']|fetch\s*\(|new\s+(?:Shared)?Worker\s*\(|navigator\.serviceWorker|WebAssembly\.instantiateStreaming|<link\b[^>]*\brel\s*=\s*["']modulepreload["'][^>]*>/gi;

/**
 * The file:// hazards of a declared `workspace_standalone_html_policy` check:
 * run only when the model declares it, never from the user's wording.
 */
export async function checkStandaloneHtmlPolicy(options: {
  workspaceRoot: string;
  changedFiles: string[];
}): Promise<string> {
  const htmlFiles = options.changedFiles.filter((filePath) => /\.html?$/i.test(filePath));
  if (htmlFiles.length === 0) {
    return JSON.stringify({
      success: true,
      summary: "No changed HTML files to check.",
      findings: []
    });
  }

  const findings: StandaloneHtmlFinding[] = [];
  for (const file of htmlFiles.slice(0, 10)) {
    let html = "";
    try {
      html = await readFile(path.join(options.workspaceRoot, file), "utf8");
    } catch (error) {
      noteSuppressedError("standalone-html-policy.checkStandaloneHtmlPolicy", error, "probe");
      continue;
    }

    for (const snippet of collectMatches(FILE_PROTOCOL_HAZARD_RE, html)) {
      findings.push({
        severity: "error",
        file,
        message: `Standalone HTML should run from file:// without a Python/http server; avoid this file-protocol hazard: ${snippet}`
      });
    }
  }

  return JSON.stringify({
    success: findings.length === 0,
    summary:
      findings.length === 0
        ? "Standalone HTML policy passed."
        : `Standalone HTML policy failed: ${findings.length} issue(s).`,
    findings: findings.slice(0, 8)
  });
}
