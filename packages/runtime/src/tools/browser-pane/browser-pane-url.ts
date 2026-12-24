/**
 * Address-bar URL normalization for the browser pane: bare hosts get a scheme,
 * http / https / about:blank and local files (`file://`, absolute or `~/`
 * paths → a canonical `file://` URL) are allowed. Agent navigation of web
 * URLs additionally runs the browser-verify SSRF rules (loopback and private
 * network pass here — opening a device on the user's network is the permission
 * plane's call, see `tools/approval/private-navigation.ts`; metadata, link-local
 * and other reserved ranges are refused); which local files may open is the host's call.
 */

import type { BrowserPaneActor } from "./browser-pane-types.js";
import { pathToFileURL } from "node:url";
import { validateBrowserVerifyUrl } from "../browser-verify/url-validation.js";
import { localFilePathOf, workspaceFileUrlOf } from "./browser-pane-local-files.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { browserSearchUrl } from "./browser-pane-search-engines.js";

export type BrowserPaneUrlResult = { ok: true; url: string } | { ok: false; error: string };

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;

/** Hosts served by the user's own machine: plain http is the right default there. */
export function isLocalDevHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".localhost") ||
    host.endsWith(".test")
  );
}

/** A page served by the user's own machine (see `isLocalDevHost`). */
export function isLocalDevUrl(url: string): boolean {
  try {
    return isLocalDevHost(new URL(url).hostname);
  } catch (error) {
    noteSuppressedError("browser-pane-url.isLocalDevUrl", error, "probe");
    return false;
  }
}

function hostOfBare(input: string): string {
  const withoutPath = input.split(/[/?#]/, 1)[0] ?? "";
  if (withoutPath.startsWith("[")) {
    const end = withoutPath.indexOf("]");
    return end > 0 ? withoutPath.slice(0, end + 1) : withoutPath;
  }
  return withoutPath.replace(/:\d+$/, "");
}

/** A bare `host:port` looks like `scheme:opaque` to URL parsing — tell them apart. */
function looksLikeBareHostWithPort(input: string): boolean {
  return /^[a-z0-9.-]+:\d+(?:[/?#]|$)/i.test(input) || /^\[[0-9a-f:]+\]:\d+/i.test(input);
}

export interface BrowserPaneUrlOptions {
  /**
   * The user's resolved search template (`resolveBrowserSearchTemplate`). Given
   * it, user input that is not an address opens a web search instead of
   * failing. The agent never searches from the address: garbage is an error.
   */
  searchTemplate?: string;
  /** Where a scheme-less address that names an existing file is looked up (`workspaceFileUrlOf`). */
  workspaceRoot?: string;
}

/** A bare single word ("wetter", "c++") is a phrase to search; hosts have a dot, port, brackets or are local. */
function isBareSearchWord(input: string): boolean {
  if (looksLikeBareHostWithPort(input)) return false;
  const host = hostOfBare(input);
  return !host.includes(".") && !host.startsWith("[") && !isLocalDevHost(host);
}

export function normalizeBrowserPaneUrl(
  raw: string,
  actor: BrowserPaneActor = "agent",
  options: BrowserPaneUrlOptions = {}
): BrowserPaneUrlResult {
  const input = raw.trim();
  if (!input) return { ok: false, error: "A URL is required." };
  if (input.toLowerCase() === "about:blank") return { ok: true, url: "about:blank" };
  const localPath = localFilePathOf(input);
  if (localPath !== null) return { ok: true, url: pathToFileURL(localPath).href };

  const workspaceFile = workspaceFileUrlOf(input, options.workspaceRoot);
  if (workspaceFile) return { ok: true, url: workspaceFile };

  const template = actor === "user" ? options.searchTemplate : undefined;
  const search =
    template === undefined
      ? undefined
      : (): BrowserPaneUrlResult => ({
          ok: true,
          url: new URL(browserSearchUrl(template, input)).toString()
        });
  const hasSpace = /\s/.test(input);
  const scheme = SCHEME_RE.exec(input)?.[1]?.toLowerCase();
  const explicitWeb = scheme === "http" || scheme === "https";
  if (search && hasSpace && !explicitWeb) return search();

  let candidate = input;
  let bare = false;
  if (input.startsWith("//")) {
    candidate = `https:${input}`;
  } else if (!scheme || looksLikeBareHostWithPort(input)) {
    if (hasSpace) return { ok: false, error: `Not a URL: "${input}".` };
    if (search && isBareSearchWord(input)) return search();
    bare = true;
    const host = hostOfBare(input);
    if (
      actor === "agent" &&
      (host.startsWith(".") || (input.includes("/") && isBareSearchWord(input)))
    ) {
      return {
        ok: false,
        error: `"${input}" is neither a web address nor an existing file in the workspace; pass a full http(s) URL or the path of a file that exists.`
      };
    }
    candidate = `${isLocalDevHost(host) ? "http" : "https"}://${input}`;
  } else if (scheme !== "http" && scheme !== "https") {
    return {
      ok: false,
      error: `The browser opens http and https pages and local files ("${scheme}:" is not allowed).`
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return search && bare ? search() : { ok: false, error: `Not a valid URL: "${input}".` };
  }
  if (!parsed.hostname) {
    return search && bare ? search() : { ok: false, error: `Not a valid URL: "${input}".` };
  }

  if (actor === "agent") {
    const checked = validateBrowserVerifyUrl(parsed.toString(), { allowPrivateNetwork: true });
    if (!checked.ok) return { ok: false, error: checked.reason };
    return { ok: true, url: checked.url };
  }
  return { ok: true, url: parsed.toString() };
}

/** Short host label for action labels ("Opened example.com"). */
export function displayHostOf(url: string): string {
  if (url === "about:blank") return "a blank page";
  if (url.startsWith("file:")) return decodeURIComponent(url.split("/").pop() ?? url);
  try {
    const parsed = new URL(url);
    return parsed.host || url;
  } catch {
    return url;
  }
}
