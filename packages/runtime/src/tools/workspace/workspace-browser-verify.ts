import { realpathSync } from "node:fs";
import path from "node:path";
import { runBrowserVerify, type BrowserVerifyRunOptions } from "../browser-verify-runner.js";
import { isBrowserVerificationInfrastructureFailure } from "../../agent/evidence/browser-verify-infrastructure-failure.js";
import { prepareFakeCamera } from "../browser-verify/fake-camera.js";
import {
  normalizeBrowserVerifyMode,
  resolveBrowserVerifyProfile
} from "../browser-verify/profile.js";
import {
  VERIFY_COLOR_SCHEMES,
  VERIFY_DEVICES,
  parseVerifyColorScheme,
  parseVerifyDevice
} from "../browser-verify/verify-device.js";
import { runStaticSmokeFallback } from "../browser-verify/static-smoke-fallback.js";
import {
  parseClickArgs,
  parseEvaluateArgs,
  parseFillArgs,
  parseKeyboardArgs
} from "../browser-verify/verify-args.js";
import { isBehavioralComplete } from "../../agent/evidence/browser-verify-evidence.js";
import {
  assessVerifyFailure,
  clearVerifyFailures
} from "../browser-verify/verify-loop-trackers.js";
import type {
  PaneVerifyState,
  WorkspaceBrowserVerifyOptions
} from "../browser-verify/verify-options.js";
import {
  mergeAutoRecipe,
  type RecipeMergeReport,
  type VerifyPlan
} from "../browser-verify/verify-recipe.js";
import { COMPARE_WORDING, compareWithPage } from "../browser-verify/verify-compare.js";
import { buildVerifyReport } from "../browser-verify/verify-report.js";
import { planScreenshotPaths } from "../browser-verify/verify-screenshots.js";
import { resolveTargetUrl } from "../browser-verify/verify-target.js";
import { appendBrowserVerifyVisionMarker } from "../browser-verify/verify-vision.js";
import type { ImageAttachment } from "../../image/types.js";
import { reportOpenedFiles } from "../../utils/tool-call-context.js";
import { normalizeWorkspaceRelPath } from "../../workspace/workspace-scan-utils.js";
import { resolveStaticPageRoot } from "./workspace-static-serve.js";

export type { WorkspaceBrowserVerifyOptions };

function runOptionsFor(
  options: WorkspaceBrowserVerifyOptions,
  url: string,
  plan: VerifyPlan,
  profile: { screenshotOnFail: boolean; snapshot: boolean },
  styleProbe: boolean,
  screenshots: { screenshotPath?: string; screenshotPathOnFail?: string }
): BrowserVerifyRunOptions {
  const { evaluate, clicks, keyboard, postClickEvaluate, waitAfterLoadMs } = plan;
  const fills = options.fills ?? [];
  return {
    url,
    warmKey: options.workspaceRoot,
    ...(options.noConsoleErrors !== undefined ? { noConsoleErrors: options.noConsoleErrors } : {}),
    ...(evaluate.length > 0 ? { evaluate } : {}),
    ...(options.seedEvaluate && options.seedEvaluate.length > 0
      ? { seedEvaluate: options.seedEvaluate }
      : {}),
    ...(clicks.length > 0 ? { clicks } : {}),
    ...(fills.length > 0 ? { fills } : {}),
    ...(keyboard.length > 0 ? { keyboard } : {}),
    ...(postClickEvaluate.length > 0 ? { postClickEvaluate } : {}),
    ...(waitAfterLoadMs !== undefined ? { waitAfterLoadMs } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.device ? { device: options.device } : {}),
    ...(options.colorScheme ? { colorScheme: options.colorScheme } : {}),
    ...(options.camera ? { camera: options.camera } : {}),
    ...(options.slide !== undefined ? { deckSlide: options.slide } : {}),
    ...(screenshots.screenshotPath ? { screenshotPath: screenshots.screenshotPath } : {}),
    ...(profile.screenshotOnFail ? { screenshotOnFail: true } : {}),
    ...(screenshots.screenshotPathOnFail
      ? { screenshotPathOnFail: screenshots.screenshotPathOnFail }
      : {}),
    ...(profile.snapshot ? { includeSnapshot: true } : {}),
    ...(styleProbe ? { styleProbe: true } : {}),
    ...(options.paneState?.storageStateJson
      ? { storageStateJson: options.paneState.storageStateJson }
      : {}),
    ...(options.paneState?.applyState ? { applyState: options.paneState.applyState } : {}),
    recheckConsoleAfterClicks: clicks.length > 0 || fills.length > 0 || keyboard.length > 0
  };
}

/** The files a static page's run was answered with, spelled as the tools name that root's files. */
export function reportServedFiles(
  root: string,
  absolute: boolean,
  served: ReadonlySet<string>
): void {
  if (served.size === 0) return;
  const realRoot = (() => {
    try {
      return realpathSync(root);
    } catch {
      return path.resolve(root);
    }
  })();
  reportOpenedFiles(
    [...served].map((file) =>
      absolute ? file : normalizeWorkspaceRelPath(path.relative(realRoot, file))
    )
  );
}

/** The page asked for (a granted one is served from its grant folder) and the URL to drive. */
async function resolveVerifyPage(options: WorkspaceBrowserVerifyOptions) {
  const page = resolveStaticPageRoot(options.workspaceRoot, options.htmlPath, options.grantRoots);
  const target = await resolveTargetUrl(page.root, {
    ...options,
    ...(page.htmlPath ? { htmlPath: page.htmlPath } : {})
  });
  if (target.ok && page.displayPath) target.htmlPath = page.displayPath;
  return { page, target };
}

/** Without a working browser, a static page still gets the smoke check. */
async function smokeFallbackFor(options: WorkspaceBrowserVerifyOptions) {
  return options.htmlPath
    ? await runStaticSmokeFallback({
        workspaceRoot: options.workspaceRoot,
        htmlPath: options.htmlPath,
        ...(options.grantRoots ? { grantRoots: options.grantRoots } : {})
      })
    : undefined;
}

/** The profile and the interaction plan of one call, with what a recipe added to it. */
async function planBrowserVerify(
  options: WorkspaceBrowserVerifyOptions,
  page: ReturnType<typeof resolveStaticPageRoot>,
  ephemeral: boolean,
  compareTo: string | undefined
) {
  // A comparison is two pictures and a measurement; a recipe's clicks would change the page it measures.
  const lookOnly = compareTo
    ? { screenshot: true, autoBehavioralRecipe: options.autoBehavioralRecipe === true }
    : {
        ...(options.screenshot !== undefined ? { screenshot: options.screenshot } : {}),
        ...(options.autoBehavioralRecipe !== undefined
          ? { autoBehavioralRecipe: options.autoBehavioralRecipe }
          : {})
      };
  const profile = resolveBrowserVerifyProfile(normalizeBrowserVerifyMode(options.mode), {
    ...lookOnly,
    ...(options.snapshot !== undefined ? { snapshot: options.snapshot } : {})
  });

  const requested: VerifyPlan = {
    evaluate: options.evaluate ?? [],
    clicks: options.clicks ?? [],
    keyboard: options.keyboard ?? [],
    postClickEvaluate: options.postClickEvaluate ?? [],
    waitAfterLoadMs: options.waitAfterLoadMs
  };
  const noMerge: RecipeMergeReport = {
    autoMergedAsserts: [],
    autoMergedInteractions: [],
    recipeMerged: false
  };
  const { plan, ...merge } =
    profile.autoBehavioralRecipe && ephemeral
      ? await mergeAutoRecipe(page.root, page.htmlPath, requested)
      : { plan: requested, ...noMerge };
  return { profile, plan, merge };
}

/** The comparison as the report carries it, with both screenshots when there are two. */
function compareField(
  compared: Awaited<ReturnType<typeof compareWithPage>>,
  absoluteShot: string | undefined,
  relativeToRoot: (file: string) => string
) {
  const compareShot = compared.screenshotAbs;
  return {
    ...compared.report,
    ...(compareShot && absoluteShot
      ? { screenshot_paths: [relativeToRoot(absoluteShot), relativeToRoot(compareShot)] }
      : {})
  };
}

/** The report with the screenshots marked for the model to see. */
function withVerifyPictures(
  json: string,
  options: WorkspaceBrowserVerifyOptions,
  pictures: string[],
  compared: boolean
) {
  return appendBrowserVerifyVisionMarker(
    json,
    pictures,
    {
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      ...(options.attachImageFromPath ? { attachImageFromPath: options.attachImageFromPath } : {})
    },
    compared ? COMPARE_WORDING : undefined
  );
}

/**
 * One-shot headless browser verification using builtin Playwright (not Playwright MCP).
 * Returns structured JSON — console errors, evaluate assertions, click results.
 */
export async function workspaceBrowserVerify(
  options: WorkspaceBrowserVerifyOptions
): Promise<string> {
  const { page, target } = await resolveVerifyPage(options);
  if (!target.ok) {
    return JSON.stringify({
      success: false,
      summary: target.summary,
      tip: "workspace_browser_verify takes the url of a running server, or html_path for static HTML."
    });
  }

  const ephemeral = target.ephemeralServer !== null;
  const compareTo = options.compareTo?.trim() || undefined;
  const { profile, plan, merge } = await planBrowserVerify(options, page, ephemeral, compareTo);
  const screenshots = await planScreenshotPaths(options.workspaceRoot, profile);

  try {
    const { style_capture: targetStyle, ...result } = await runBrowserVerify(
      runOptionsFor(options, target.url, plan, profile, Boolean(compareTo), screenshots)
    );
    if (target.servedFiles)
      reportServedFiles(page.root, Boolean(page.displayPath), target.servedFiles);

    const behavioralComplete = isBehavioralComplete(result);
    const verifyKey = `${options.workspaceRoot}::${target.htmlPath ?? target.url}`;

    const infraUnavailable = isBrowserVerificationInfrastructureFailure(JSON.stringify(result));
    // Convergence thaws the failure brake: without this a pass never reset
    // the FIXATION / LOOP CAP maps and the next failure re-fixated instantly.
    if (result.success && !infraUnavailable) clearVerifyFailures(verifyKey);
    const staticFallback = infraUnavailable ? await smokeFallbackFor(options) : undefined;

    const failure = assessVerifyFailure(result, verifyKey, infraUnavailable);
    const compared = compareTo
      ? await compareWithPage(options, compareTo, {
          style: targetStyle,
          screenshotAbs: result.screenshot_path
        })
      : undefined;

    // The runner returns an absolute screenshot path; hand the model the exact
    // workspace-relative path instead so `workspace_read` on it just works (a
    // small model otherwise reconstructs it and drops the leading dot in
    // `.mokun/…`, then chases a "file not found").
    const absoluteShot = result.screenshot_path;
    const absoluteSheets = result.screenshot_paths;
    const relativeToRoot = (file: string) => path.relative(options.workspaceRoot, file);
    const compareShot = compared?.screenshotAbs;
    const json = buildVerifyReport({
      result,
      mode: profile.mode,
      ephemeral,
      target,
      screenshotRel: absoluteShot ? relativeToRoot(absoluteShot) : undefined,
      ...(absoluteSheets ? { screenshotRels: absoluteSheets.map(relativeToRoot) } : {}),
      behavioralComplete,
      infraUnavailable,
      staticFallback,
      merge,
      failure,
      ...(options.device ? { device: options.device } : {}),
      ...(options.colorScheme ? { color_scheme: options.colorScheme } : {}),
      ...(options.camera ? { camera: options.camera.shows } : {}),
      ...(compared ? { compare: compareField(compared, absoluteShot, relativeToRoot) } : {})
    });

    if (absoluteShot && options.visionAvailable !== false) {
      const pictures = [
        ...(absoluteSheets ?? [absoluteShot]),
        ...(compareShot ? [compareShot] : [])
      ];
      return withVerifyPictures(json, options, pictures, Boolean(compareShot));
    }
    return json;
  } finally {
    await target.ephemeralServer?.close();
  }
}

export async function workspaceBrowserVerifyFromArgs(
  workspaceRoot: string,
  args: Record<string, unknown>,
  visionDeps?: {
    sessionId?: string;
    attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
    visionAvailable?: boolean;
    grantRoots?: readonly string[];
    paneState?: PaneVerifyState;
  }
): Promise<string> {
  const device = parseVerifyDevice(args.device);
  if (device === "invalid") {
    return JSON.stringify({
      success: false,
      summary: `device must be one of ${VERIFY_DEVICES.join(", ")} (got ${JSON.stringify(args.device)}). Omit it for the default window.`
    });
  }
  const colorScheme = parseVerifyColorScheme(args.color_scheme);
  if (colorScheme === "invalid") {
    return JSON.stringify({
      success: false,
      summary: `color_scheme must be one of ${VERIFY_COLOR_SCHEMES.join(", ")} (got ${JSON.stringify(args.color_scheme)}). Omit it for the browser's own.`
    });
  }
  const cameraArg = typeof args.camera === "string" ? args.camera.trim() : "";
  const camera = cameraArg ? await prepareFakeCamera(workspaceRoot, cameraArg) : undefined;
  if (camera && !camera.ok) return JSON.stringify({ success: false, summary: camera.error });
  const mode = typeof args.mode === "string" ? normalizeBrowserVerifyMode(args.mode) : "verify";
  const slideArg = Number(args.slide);
  const deckSlide = Number.isInteger(slideArg) && slideArg >= 1 ? slideArg : undefined;
  const allowRelaxedConsole = mode === "inspect" && args.no_console_errors === false;
  const run = workspaceBrowserVerify({
    workspaceRoot,
    ...(visionDeps?.grantRoots?.length ? { grantRoots: visionDeps.grantRoots } : {}),
    ...(typeof args.url === "string" ? { url: args.url } : {}),
    ...(typeof args.html_path === "string" ? { htmlPath: args.html_path } : {}),
    ...(typeof args.compare_to === "string" ? { compareTo: args.compare_to } : {}),
    ...(allowRelaxedConsole ? { noConsoleErrors: false } : {}),
    evaluate: parseEvaluateArgs(args.evaluate),
    seedEvaluate: parseEvaluateArgs(args.seed_evaluate ?? args.seedEvaluate),
    clicks: parseClickArgs(args.click ?? args.clicks),
    fills: parseFillArgs(args.fill ?? args.fills),
    keyboard: parseKeyboardArgs(args.keyboard),
    postClickEvaluate: parseEvaluateArgs(args.post_click_evaluate ?? args.postClickEvaluate),
    ...(typeof args.wait_after_load_ms === "number"
      ? { waitAfterLoadMs: args.wait_after_load_ms }
      : {}),
    ...(typeof args.timeout_ms === "number" ? { timeoutMs: args.timeout_ms } : {}),
    ...(deckSlide !== undefined ? { slide: deckSlide } : {}),
    ...(device ? { device } : {}),
    ...(colorScheme ? { colorScheme } : {}),
    ...(camera ? { camera: camera.camera } : {}),
    ...(args.screenshot === true ? { screenshot: true } : {}),
    ...(args.screenshot === false ? { screenshot: false } : {}),
    ...(args.snapshot === true ? { snapshot: true } : {}),
    ...(args.snapshot === false ? { snapshot: false } : {}),
    ...(typeof args.mode === "string" ? { mode } : {}),
    ...(args.auto_behavioral_recipe === false ? { autoBehavioralRecipe: false } : {}),
    ...(args.auto_behavioral_recipe === true ? { autoBehavioralRecipe: true } : {}),
    ...(visionDeps?.sessionId ? { sessionId: visionDeps.sessionId } : {}),
    ...(visionDeps?.attachImageFromPath
      ? { attachImageFromPath: visionDeps.attachImageFromPath }
      : {}),
    ...(visionDeps?.visionAvailable === false ? { visionAvailable: false } : {}),
    ...(visionDeps?.paneState ? { paneState: visionDeps.paneState } : {})
  });
  try {
    return await run;
  } finally {
    await camera?.camera.dispose?.();
  }
}
