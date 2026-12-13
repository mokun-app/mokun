/**
 * Argument peeling shared by the per-family tool label modules.
 */

import {
  extractToolCommand,
  extractToolPath,
  extractToolQuery,
  extractToolUrls
} from "../presentation/tool-arg-extract.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export function extractPath(args: Record<string, unknown>): string {
  return extractToolPath(args) ?? "";
}

export function extractCommand(args: Record<string, unknown>): string {
  return extractToolCommand(args, 80) ?? "";
}

export function extractQuery(args: Record<string, unknown>, toolName?: string): string {
  return extractToolQuery(args, toolName, 80) ?? "";
}

export function extractUrls(args: Record<string, unknown>, max = 4): string[] {
  return extractToolUrls(args, max);
}

export function displayArtifactPath(path: string): string {
  return path.startsWith("artifacts/") ? path : `artifacts/${path}`;
}

/** `…/a/b` for a path deeper than three segments. */
export function shortPath(path: string): string {
  const parts = path.split("/");
  return parts.length > 3 ? `…/${parts.slice(-2).join("/")}` : path;
}

/** Host of a URL, or undefined when it does not parse. */
export function urlHost(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch (error) {
    noteSuppressedError("tool-labels.urlHost", error, "probe");
    return undefined;
  }
}

/** A model-supplied argument is text only when it is a non-empty string. */
export function stringArg(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}
