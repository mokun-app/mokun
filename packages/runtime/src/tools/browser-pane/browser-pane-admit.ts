/**
 * Whether the pane may open an address: it must parse, a local file must be one
 * the actor may open, a private-network host the user approved is trusted, and
 * the network guard must let the address in. A refusal names the reason; the
 * ones that come from the guard also carry the address so the page can show
 * why nothing opened (`BrowserPaneState.loadError`).
 */

import type { BrowserPaneNetworkGuard } from "./browser-pane-network-guard.js";
import {
  localFilePathOf,
  resolvePaneTarget,
  type BrowserPaneLocalFiles,
  type LocalFileResolver
} from "./browser-pane-local-files.js";
import type { BrowserPaneActor } from "./browser-pane-types.js";
import { displayHostOf, normalizeBrowserPaneUrl } from "./browser-pane-url.js";

export type PaneAdmission =
  | { ok: true; url: string; label: string }
  | { ok: false; error: string; refusedUrl?: string };

export async function admitPaneAddress(
  deps: { localFiles: BrowserPaneLocalFiles; guard: BrowserPaneNetworkGuard },
  url: string,
  actor: BrowserPaneActor,
  options: {
    resolveLocalFile?: LocalFileResolver;
    trustPrivateHost?: boolean;
    /** A paired phone typed the address: no local file or path, and the network guard judges it as it does the agent's. */
    remote?: boolean;
    /** The user's search template: input that is not an address opens a search (user actor only). */
    searchTemplate?: string;
    /** Where a scheme-less address naming an existing file resolves (agent calls). */
    workspaceRoot?: string;
  }
): Promise<PaneAdmission> {
  if (options.remote && (/^file:/i.test(url.trim()) || localFilePathOf(url) !== null)) {
    return { ok: false, error: "A paired device may open web pages only, not files on this Mac." };
  }
  const normalized = normalizeBrowserPaneUrl(url, actor, {
    ...(options.searchTemplate === undefined ? {} : { searchTemplate: options.searchTemplate }),
    ...(options.workspaceRoot === undefined ? {} : { workspaceRoot: options.workspaceRoot })
  });
  if (!normalized.ok) return { ok: false, error: normalized.error };
  const target = await resolvePaneTarget(
    normalized.url,
    actor,
    options.resolveLocalFile,
    deps.localFiles
  );
  if (!target.ok) return { ok: false, error: target.error };
  if (actor === "agent" && options.trustPrivateHost) {
    const untrusted = await deps.guard.trustApprovedPrivateUrl(target.url);
    if (untrusted) return { ok: false, error: untrusted, refusedUrl: target.url };
  }
  const refusal = await deps.guard.admitNavigation(target.url, options.remote ? "agent" : actor);
  if (refusal) return { ok: false, error: refusal, refusedUrl: target.url };
  return { ok: true, url: target.url, label: displayHostOf(normalized.url) };
}
