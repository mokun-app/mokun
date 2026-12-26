/**
 * Where a verify run points: an explicit dev-server URL, or an ephemeral static
 * server over the workspace page (a workspace `file://` URL maps to the same
 * path, since Playwright rejects `file:`).
 */

import {
  buildStaticPageUrl,
  detectHtmlEntry,
  tryWorkspaceHtmlPathFromFileUrl
} from "../workspace/workspace-static-serve.js";
import { startStaticServer, type StaticServer } from "../workspace/workspace-static-server.js";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { missingTargetError } from "../tool-arg-targets.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

export const EPHEMERAL_URL_WARNING =
  "Ephemeral static server was stopped after verify. Do NOT navigate to this URL via MCP Playwright " +
  "or manual http.server — re-run workspace_browser_verify with evaluate/clicks/screenshot instead.";

async function startEphemeralHtmlTarget(
  workspaceRoot: string,
  htmlPath?: string
): Promise<
  | {
      ok: true;
      url: string;
      htmlPath?: string;
      ephemeralServer: StaticServer;
      ephemeralPort: number;
      /** Absolute files the page's requests were answered with, filled while the server runs. */
      servedFiles: ReadonlySet<string>;
    }
  | { ok: false; summary: string }
> {
  const entry = await detectHtmlEntry(workspaceRoot, htmlPath);
  if (!entry) {
    return {
      ok: false,
      summary: `${missingTargetError("workspace_browser_verify")} — no index.html was found to auto-detect. Pass \`url\` for a running dev server or \`html_path\` for a static page.`
    };
  }

  let server: StaticServer;
  const servedFiles = new Set<string>();
  try {
    server = await startStaticServer(entry.serveDir, (file) => servedFiles.add(file));
  } catch (error) {
    return {
      ok: false,
      summary: `Failed to start the ephemeral static server for browser verify: ${unknownErrorMessage(error)}`
    };
  }
  const port = server.port;

  return {
    ok: true,
    url: buildStaticPageUrl(port, entry.htmlPath),
    htmlPath: entry.htmlPath,
    ephemeralServer: server,
    ephemeralPort: port,
    servedFiles
  };
}

export async function resolveTargetUrl(
  workspaceRoot: string,
  options: { url?: string; htmlPath?: string }
): Promise<
  | {
      ok: true;
      url: string;
      htmlPath?: string;
      ephemeralServer: StaticServer | null;
      ephemeralPort: number | null;
      servedFiles?: ReadonlySet<string>;
    }
  | { ok: false; summary: string }
> {
  const explicitUrl = options.url?.trim();
  if (explicitUrl) {
    // file:// under the workspace → same ephemeral http path as html_path.
    // Playwright rejects file:; models still pass it after opening the page locally.
    // A bare path (no scheme; a drive letter is not one) is a workspace page named in the wrong field.
    const asFileUrl = /^[a-z][a-z\d+.-]+:/i.test(explicitUrl)
      ? explicitUrl
      : pathToFileURL(path.resolve(workspaceRoot, explicitUrl)).href;
    const fromFile = tryWorkspaceHtmlPathFromFileUrl(workspaceRoot, asFileUrl);
    if (fromFile) {
      return startEphemeralHtmlTarget(workspaceRoot, fromFile);
    }
    if (/^file:/i.test(explicitUrl)) {
      return {
        ok: false,
        summary:
          "file:// URL is outside the workspace (or not HTML). Pass `html_path` for workspace pages, or an http(s) URL for a running dev server."
      };
    }
    return { ok: true, url: explicitUrl, ephemeralServer: null, ephemeralPort: null };
  }

  return startEphemeralHtmlTarget(workspaceRoot, options.htmlPath);
}
