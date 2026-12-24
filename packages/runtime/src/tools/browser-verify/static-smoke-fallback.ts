/**
 * Browser verify without a browser: when Chromium is unavailable, a local page
 * still gets the static web smoke (integration + syntax + HTTP fetch) inside
 * the same `workspace_browser_verify` call. The host picks the engine, so no
 * surface needs a second verify tool for the infrastructure case.
 */

import { isRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { workspaceWebSmoke } from "../workspace/workspace-web-smoke.js";

export interface StaticSmokeFallback {
  success: boolean;
  summary: string;
}

export async function runStaticSmokeFallback(options: {
  workspaceRoot: string;
  htmlPath: string;
  grantRoots?: readonly string[];
}): Promise<StaticSmokeFallback | undefined> {
  try {
    const raw = await workspaceWebSmoke({
      workspaceRoot: options.workspaceRoot,
      htmlPath: options.htmlPath,
      ...(options.grantRoots?.length ? { grantRoots: options.grantRoots } : {})
    });
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return undefined;
    return {
      success: parsed.success === true,
      summary: typeof parsed.summary === "string" ? parsed.summary : ""
    };
  } catch (error) {
    noteSuppressedError("static-smoke-fallback", error, "best-effort");
    return undefined;
  }
}

/** The model-facing next step after a browser-less verify. */
export function staticFallbackNextStep(fallback: StaticSmokeFallback | undefined): string {
  const tail = "Do not retry browser verify or install Playwright in the project.";
  if (!fallback) return `Browser verify unavailable — continue without it. ${tail}`;
  return fallback.success
    ? `Browser verify is unavailable here; the static web smoke ran instead and passed. ${tail} Ask the user to hard-reload if their live page still looks stale.`
    : `Browser verify is unavailable here; the static web smoke ran instead and failed: ${fallback.summary} Fix that first. ${tail}`;
}
