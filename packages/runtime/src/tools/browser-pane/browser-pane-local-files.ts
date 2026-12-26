/**
 * Local files in the browser pane. A `file://` page in Chromium may embed
 * other local files (an `<iframe src="file:///…/.ssh/id_rsa">`) and the
 * pane's snapshot would read them, while Playwright cannot route `file:`
 * requests. So a local file is served instead, through one root-confined
 * loopback server per root directory (`startStaticServer`: nothing outside
 * the root, no hidden segments). The pane still shows the `file://` address.
 */

import { realpathSync, statSync } from "node:fs";
import { stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import {
  isServedCredentialPath,
  startStaticServer,
  type StaticServer
} from "../workspace/workspace-static-server.js";

/** A local file the pane may open, and the directory it may load resources from. */
export interface LocalFileTarget {
  path: string;
  root: string;
}

/** Granted-roots check for agent navigation; null when the file is not allowed. */
export type LocalFileResolver = (requested: string) => LocalFileTarget | null;

/** Filesystem path of a `file://` URL or an absolute / `~/` path; null otherwise. */
export function localFilePathOf(input: string): string | null {
  const raw = input.trim();
  if (/^file:/i.test(raw)) {
    try {
      return fileURLToPath(raw);
    } catch (error) {
      noteSuppressedError("browser-pane-local-files.localFilePathOf", error, "probe");
      return null;
    }
  }
  if (raw.startsWith("~/")) return path.join(os.homedir(), raw.slice(2));
  if (path.isAbsolute(raw) && !raw.startsWith("//")) return raw;
  return null;
}

/** The real path of `target`; a missing tail resolves by its nearest existing parent. */
function realPathOrParent(target: string): string {
  const absolute = path.resolve(target);
  const tail: string[] = [];
  let current = absolute;
  for (;;) {
    try {
      return path.join(realpathSync(current), ...tail);
    } catch (error) {
      noteSuppressedError("browser-pane-local-files.realPathOrParent", error, "probe");
      const parent = path.dirname(current);
      if (parent === current) return absolute;
      tail.unshift(path.basename(current));
      current = parent;
    }
  }
}

/** True when `target` lies inside `dir` once symlinks and `..` are resolved (`dir` itself counts). */
export function isPathInsideDir(target: string, dir: string): boolean {
  const relative = path.relative(realPathOrParent(dir), realPathOrParent(target));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** True when `url` is a `file://` address whose file lies inside `dir`. */
export function isFileUrlInsideDir(url: string, dir: string): boolean {
  if (!/^file:/i.test(url)) return false;
  const filePath = localFilePathOf(url);
  return filePath !== null && isPathInsideDir(filePath, dir);
}

/**
 * The `file://` URL of a scheme-less address that names an existing file
 * relative to `root` (`artifacts/todo/index.html`); undefined for anything
 * else — a host, an absolute path, a file outside the root.
 */
export function workspaceFileUrlOf(raw: string, root: string | undefined): string | undefined {
  const input = raw.trim();
  if (!root || !input || /^[a-z][a-z0-9+.-]*:/i.test(input) || input.startsWith("//")) {
    return undefined;
  }
  if (path.isAbsolute(input) || input.startsWith("~")) return undefined;
  const candidate = path.resolve(root, input);
  try {
    if (!statSync(candidate).isFile()) return undefined;
  } catch (error) {
    noteSuppressedError("browser-pane-local-files.workspaceFileUrlOf", error, "probe");
    return undefined;
  }
  return isPathInsideDir(candidate, root) ? pathToFileURL(candidate).href : undefined;
}

/** The user's own pick: any existing file, resources from its folder. */
export async function userLocalFileTarget(filePath: string): Promise<LocalFileTarget | null> {
  try {
    const info = await stat(filePath);
    return info.isFile() ? { path: filePath, root: path.dirname(filePath) } : null;
  } catch (error) {
    noteSuppressedError("browser-pane-local-files.userLocalFileTarget", error, "probe");
    return null;
  }
}

/** One loopback server per root for the pane's lifetime (`startStaticServer`). */
export class BrowserPaneLocalFiles {
  private readonly servers = new Map<string, StaticServer>();

  /** The served URL that shows `target` in the pane. */
  async urlFor(target: LocalFileTarget): Promise<string> {
    const root = path.resolve(target.root);
    let server = this.servers.get(root);
    if (!server) {
      server = await startStaticServer(root);
      this.servers.set(root, server);
    }
    const rel = path.relative(root, path.resolve(target.path)).split(path.sep);
    return `${server.origin}/${rel.map(encodeURIComponent).join("/")}`;
  }

  /** The `file://` address behind a served URL; other URLs unchanged. */
  displayUrl(url: string): string {
    for (const [root, { origin }] of this.servers) {
      if (url !== origin && !url.startsWith(`${origin}/`)) continue;
      try {
        const served = new URL(url);
        const segments = served.pathname.split("/").filter(Boolean).map(decodeURIComponent);
        return pathToFileURL(path.join(root, ...segments)).href + served.search + served.hash;
      } catch (error) {
        noteSuppressedError("browser-pane-local-files.displayUrl", error, "probe");
        return url;
      }
    }
    return url;
  }

  async close(): Promise<void> {
    const servers = [...this.servers.values()];
    this.servers.clear();
    await Promise.all(servers.map((server) => server.close()));
  }
}

/**
 * What the pane's `page.goto` opens: web URLs as they are, a local file
 * through its root's loopback server. The agent may open only files its
 * resolver grants (workspace and granted folders); the user any existing file.
 */
export async function resolvePaneTarget(
  url: string,
  actor: "agent" | "user",
  resolveLocalFile: LocalFileResolver | undefined,
  localFiles: BrowserPaneLocalFiles
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const filePath = url.startsWith("file:") ? localFilePathOf(url) : null;
  if (filePath === null) return { ok: true, url };
  if (actor === "agent" && isServedCredentialPath(filePath)) {
    return {
      ok: false,
      error: `${path.basename(filePath)} holds credentials and is not opened in the pane; workspace_read asks the user before reading such a file.`
    };
  }
  const target =
    actor === "agent"
      ? (resolveLocalFile?.(filePath) ?? null)
      : await userLocalFileTarget(filePath);
  if (!target) {
    return {
      ok: false,
      error:
        actor === "agent"
          ? `${filePath} is not a file in the workspace or a granted folder.`
          : `${filePath} is not a file.`
    };
  }
  try {
    return { ok: true, url: await localFiles.urlFor(target) };
  } catch (error) {
    return {
      ok: false,
      error: `The local file could not be served: ${unknownErrorMessage(error)}`
    };
  }
}
