import type { ServerResponse } from "node:http";
import { errorTextFor } from "./companion-error-text.js";
import {
  ARTIFACT_FS_AREA,
  ARTIFACT_JSON_HEADERS,
  artifactFileHeaders,
  artifactFileScopeFor,
  parseArtifactRequestPath,
  serveArtifactRequest
} from "./artifact-files.js";
import {
  designDraftHtmlOf,
  designDraftSourceOf,
  designPageVersionsOf,
  parseDesignViewQuery,
  serveDesignViewRequest
} from "./artifact-design-view.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";
import type { IpcServerDeps } from "./ipc-server-deps.js";

/**
 * The deps the file routes read. A phone's view has no granted or working
 * folders, so `@fs/` refs resolve nothing outside the chat's own folders.
 */
export function artifactDepsFor(deps: IpcServerDeps, tier: IpcClientAuthTier): IpcServerDeps {
  return tier === "companion" ? { ...deps, getPreviewRoots: () => [] } : deps;
}

/** Serve chat files/listings (and `@fs/` files of the chat's folders) to the clients' web views. */
export function handleGetArtifact(
  deps: Pick<IpcServerDeps, "checkpointManager" | "openSessionDeps" | "sessionDeps" | "store">,
  artifactDeps: Pick<
    IpcServerDeps,
    "getPreviewRoots" | "resolveChatProjectRoots" | "sessionDeps" | "store"
  >,
  pathname: string,
  query: Record<string, unknown>,
  res: ServerResponse
): void {
  const request = parseArtifactRequestPath(pathname);
  const scope = request ? artifactFileScopeFor(artifactDeps, request.sessionId) : null;
  const fsRef = request?.relPath?.split("/")[0] === ARTIFACT_FS_AREA;
  if (!request || !scope || (scope.projectRoots.length === 0 && !fsRef)) {
    res.writeHead(404, ARTIFACT_JSON_HEADERS);
    res.end(JSON.stringify({ error: "Not found" }));
    return;
  }
  const designView = parseDesignViewQuery(query);
  const result = designView
    ? serveDesignViewRequest(
        scope,
        request,
        designView,
        (abs) => designPageVersionsOf(deps, request.sessionId, abs),
        (ref) => designDraftHtmlOf(deps, request.sessionId, ref),
        (ref) => designDraftSourceOf(deps, request.sessionId, ref)
      )
    : serveArtifactRequest(scope, request);
  switch (result.kind) {
    case "list":
      res.writeHead(200, ARTIFACT_JSON_HEADERS);
      res.end(JSON.stringify({ artifacts: result.entries }));
      return;
    case "file":
      res.writeHead(
        200,
        artifactFileHeaders(result.mimeType, result.body.length, {
          designView: designView !== null
        })
      );
      res.end(result.body);
      return;
    case "error":
      res.writeHead(result.status, ARTIFACT_JSON_HEADERS);
      res.end(JSON.stringify({ error: errorTextFor(res, result.message) }));
      return;
  }
}
