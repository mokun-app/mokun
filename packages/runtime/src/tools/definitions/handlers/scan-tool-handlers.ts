import {
  workspacePerfScan,
  type WorkspacePerfScanOptions
} from "../../workspace/workspace-perf-scan.js";
import {
  workspaceQualityScan,
  type WorkspaceQualityScanOptions
} from "../../workspace/workspace-quality-scan.js";
import { type QualitySessionDelta } from "../../workspace/workspace-quality-god-file.js";
import { workspaceProjectVerify } from "../../project-verifier.js";
import type { VerifyBaselineRunner } from "../../project-verify-baseline.js";
import {
  PROJECT_VERIFY_CHECK_IDS,
  type ProjectVerifyCheckId,
  type ProjectVerifyProfile
} from "../../project-verify-static-checks.js";
import { workspaceConsistencyCheck } from "../../workspace/workspace-consistency-check.js";
import { workspaceIntegrationCheck } from "../../workspace/workspace-integration-check.js";
import { workspaceAssetIntegrationCheck } from "../../workspace/workspace-asset-integration-check.js";
import { workspaceWebSmoke } from "../../workspace/workspace-web-smoke.js";
import { workspaceBrowserVerifyFromArgs } from "../../workspace/workspace-browser-verify.js";
import type { PaneVerifyState } from "../../browser-verify/verify-options.js";
import { paneStateScope, scopeStorageState } from "../../browser-verify/pane-state-scope.js";
import { isEgressApproved } from "../../approval/egress-approval.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { workspacePackageSecurityCheck } from "../../workspace/workspace-package-security-check.js";
import { workspaceEnvironmentCheck } from "../../workspace/workspace-environment-check.js";
import { workspaceContractCheck } from "../../../agent/contracts/index.js";
import type { ImageAttachment } from "../../../image/types.js";
import { renderBlockedRefusal } from "../../../agent/policy/steering-render.js";
import { coerceStringArray } from "../../../agent/dialect/tool-arg-json.js";
import { isLoopbackHttpUrl } from "../../../utils/loopback-host.js";
import { resolveReadSandboxRoots, type WorkspaceGrant } from "../../sandbox-roots.js";

function parseRequestedPaths(args: Record<string, unknown>): string[] | undefined {
  const paths = coerceStringArray(args.paths, 500);
  return paths.length > 0 ? paths : undefined;
}

/**
 * Verify starts from a blank profile. `storage_state: "session"` opts in to this
 * conversation's pane state — the sealed storage snapshot plus the jar's
 * freshest cookies (flushed now, applied read-only, nothing flows back) — for
 * localhost pages; a non-local page also needs the user's approval for that
 * URL (the permission middleware asks, see `egress-approval.ts`), and then only
 * that site's state joins. Incognito chats have no jar and share nothing.
 */
export async function resolvePaneVerifyState(
  args: Record<string, unknown>,
  deps: WorkspaceScanToolDeps
): Promise<PaneVerifyState | undefined> {
  if (args.storage_state !== "session") return undefined;
  const jar = deps.browserPane?.cookies;
  if (!jar) return undefined;
  const url = typeof args.url === "string" ? args.url : "";
  const scope = paneStateScope(isEgressApproved("signed_in_state", url) ? url : undefined);
  await jar.captureNow();
  const snapshot = await jar.loadStorageState();
  const storageStateJson = snapshot ? scopeStorageState(snapshot, scope) : undefined;
  return {
    ...(storageStateJson ? { storageStateJson } : {}),
    applyState: (context) => jar.applyCookiesReadonly(context, scope.cookie)
  };
}

function parseRequestedVerifyChecks(
  args: Record<string, unknown>
): ProjectVerifyCheckId[] | undefined {
  // Filter after coercion rather than truncating at the number of known ids;
  // malformed/unknown entries must not hide a valid check later in the array.
  const rawChecks = coerceStringArray(args.checks, 100);
  if (rawChecks.length === 0) return undefined;
  const allowed = new Set<string>(PROJECT_VERIFY_CHECK_IDS);
  const checks = rawChecks.filter((item): item is ProjectVerifyCheckId => allowed.has(item));
  return checks.length > 0 ? [...new Set(checks)] : undefined;
}

function parseVerifyProfile(args: Record<string, unknown>): ProjectVerifyProfile | undefined {
  return args.profile === "default" || args.profile === "full" ? args.profile : undefined;
}

export interface WorkspaceScanToolDeps {
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** False when the live model cannot see images. Undefined keeps the attach path. */
  visionAvailable?: boolean;
  /** Grants — browser verify serves pages from them by absolute path (project library). */
  grants?: readonly WorkspaceGrant[];
  sessionDelta?: QualitySessionDelta;
  verifyBaseline?: VerifyBaselineRunner;
  /** This conversation's persistent browser pane (`storage_state: "session"`). */
  browserPane?: BrowserPaneHost;
}

/** `workspace_web_smoke`: one static HTML smoke over the workspace and its grants. */
function runWebSmoke(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WorkspaceScanToolDeps
) {
  const requested = parseRequestedPaths(args);
  return workspaceWebSmoke({
    workspaceRoot,
    grantRoots: resolveReadSandboxRoots({ grants: deps.grants ?? [] }),
    ...(typeof args.html_path === "string" ? { htmlPath: args.html_path } : {}),
    ...(requested && requested.length > 0 ? { paths: requested } : {})
  });
}

/** `workspace_browser_verify`: a signed-in check of a remote page needs the user's approval. */
async function runBrowserVerify(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WorkspaceScanToolDeps
): Promise<string> {
  const comparedAddress =
    typeof args.compare_to === "string" && /^https?:/i.test(args.compare_to)
      ? args.compare_to
      : undefined;
  const remoteAddress = [args.url, comparedAddress].find(
    (address): address is string => typeof address === "string" && !isLoopbackHttpUrl(address)
  );
  if (
    args.storage_state === "session" &&
    remoteAddress !== undefined &&
    !isEgressApproved("signed_in_state", remoteAddress)
  ) {
    return JSON.stringify({
      success: false,
      summary: renderBlockedRefusal({
        code: "signed_in_state",
        body:
          'storage_state "session" for a page outside localhost needs the user\'s approval, ' +
          "which this call did not have. Drop storage_state to check the page signed out, or ask the user to open it in the browser pane."
      })
    });
  }
  const paneState = await resolvePaneVerifyState(args, deps);
  return workspaceBrowserVerifyFromArgs(workspaceRoot, args, {
    grantRoots: resolveReadSandboxRoots({ grants: deps.grants ?? [] }),
    ...(deps.sessionId ? { sessionId: deps.sessionId } : {}),
    ...(deps.attachImageFromPath ? { attachImageFromPath: deps.attachImageFromPath } : {}),
    ...(deps.visionAvailable === false ? { visionAvailable: false } : {}),
    ...(paneState ? { paneState } : {})
  });
}

/** Dispatch workspace scan/verify tools. Returns null when `name` is not handled here. */
export async function handleWorkspaceScanTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WorkspaceScanToolDeps = {}
): Promise<string | null> {
  if (name === "workspace_consistency_check") {
    return workspaceConsistencyCheck(workspaceRoot, args);
  }

  if (name === "workspace_contract_check") {
    return workspaceContractCheck(workspaceRoot, args);
  }

  if (name === "workspace_integration_check") {
    return workspaceIntegrationCheck(workspaceRoot, args);
  }

  if (name === "workspace_asset_integration_check") {
    return workspaceAssetIntegrationCheck(workspaceRoot, args);
  }

  if (name === "workspace_web_smoke") return runWebSmoke(workspaceRoot, args, deps);

  if (name === "workspace_browser_verify") return runBrowserVerify(workspaceRoot, args, deps);

  if (name === "workspace_package_security_check") {
    return workspacePackageSecurityCheck(workspaceRoot);
  }

  if (name === "workspace_environment_check") {
    return workspaceEnvironmentCheck(workspaceRoot);
  }

  if (name === "workspace_perf_scan") {
    const requested = parseRequestedPaths(args);
    const scanOpts: WorkspacePerfScanOptions = { workspaceRoot };
    if (requested && requested.length > 0) scanOpts.paths = requested;
    if (typeof args.max_files === "number") {
      scanOpts.maxFiles = Math.max(1, Math.min(120, Math.floor(args.max_files)));
    }
    return workspacePerfScan(scanOpts);
  }

  if (name === "workspace_quality_scan") {
    const requested = parseRequestedPaths(args);
    const scanOpts: WorkspaceQualityScanOptions = { workspaceRoot };
    if (requested && requested.length > 0) scanOpts.paths = requested;
    if (typeof args.max_files === "number") {
      scanOpts.maxFiles = Math.max(1, Math.min(120, Math.floor(args.max_files)));
    }
    if (deps.sessionDelta) scanOpts.sessionDelta = deps.sessionDelta;
    return workspaceQualityScan(scanOpts);
  }

  if (name === "workspace_verify_project") {
    const requested = parseRequestedPaths(args);
    const requestedChecks = parseRequestedVerifyChecks(args);
    const profile = parseVerifyProfile(args);
    return workspaceProjectVerify({
      workspaceRoot,
      ...(requested && requested.length > 0 ? { paths: requested } : {}),
      includeTests: args.include_tests !== false,
      includeAudit: args.include_audit !== false,
      includeQualityScan: args.include_quality_scan !== false,
      ...(requestedChecks ? { checks: requestedChecks } : {}),
      ...(profile ? { profile } : {}),
      ...(deps.sessionDelta ? { sessionDelta: deps.sessionDelta } : {}),
      ...(deps.verifyBaseline ? { baseline: deps.verifyBaseline } : {})
    });
  }

  return null;
}
