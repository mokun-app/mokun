import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { resolveHtmlLocalRef } from "./reference-coherence.js";
import { detectHtmlEntry } from "./workspace/workspace-static-serve.js";
import { readPackageJsonShape, type PackageJsonShape } from "./project-tooling-probe.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const NODE_APP_DEP_MARKERS = [
  "react",
  "react-dom",
  "next",
  "vue",
  "nuxt",
  "svelte",
  "@sveltejs/kit",
  "vite",
  "webpack",
  "express",
  "fastify",
  "nestjs",
  "@angular/core",
  "electron"
];

/** True when package.json looks like a real Node app / bundler project. */
export function packageJsonImpliesNodeApp(pkg: PackageJsonShape | null | undefined): boolean {
  if (!pkg) return false;
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  if (NODE_APP_DEP_MARKERS.some((name) => Boolean(deps[name]))) return true;
  const scripts = Object.values(pkg.scripts ?? {}).join(" ");
  return /\b(?:next|vite|webpack|react-scripts|nuxt|svelte-kit|electron)\b/i.test(scripts);
}

/**
 * List local script paths referenced by the primary HTML entry (relative to workspace).
 * General HTML discovery — not project-folder special cases.
 */
export async function listHtmlLinkedScripts(
  workspaceRoot: string,
  htmlPath?: string
): Promise<{ htmlPath: string; scripts: string[] } | null> {
  const entry = await detectHtmlEntry(workspaceRoot, htmlPath);
  if (!entry) return null;
  const abs = path.join(workspaceRoot, entry.htmlPath);
  let html: string;
  try {
    html = await readFile(abs, "utf8");
  } catch (error) {
    noteSuppressedError("vanilla-web-project.listHtmlLinkedScripts", error, "probe");
    return null;
  }
  const htmlDir = path.dirname(abs);
  const scripts: string[] = [];
  for (const match of html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
    const src = match[1];
    if (!src) continue;
    const rel = resolveHtmlLocalRef(src, htmlDir, workspaceRoot);
    if (rel) scripts.push(rel);
  }
  return { htmlPath: entry.htmlPath, scripts };
}

/**
 * Vanilla static web: HTML (+ optional local JS/CSS), double-click / static-server
 * delivery. Not a Node toolchain project — even if a scaffold package.json exists.
 *
 * Markup-only HTML (tables/reports under `artifacts/`) counts: requiring a
 * `<script>` would force those workspaces through Node verify → "partial /
 * install deps" fails and discard finished answers.
 */
export async function isVanillaStaticWebWorkspace(
  workspaceRoot: string,
  options?: { htmlHints?: string[] }
): Promise<boolean> {
  if (
    existsSync(path.join(workspaceRoot, "next.config.js")) ||
    existsSync(path.join(workspaceRoot, "next.config.mjs")) ||
    existsSync(path.join(workspaceRoot, "next.config.ts")) ||
    existsSync(path.join(workspaceRoot, "vite.config.js")) ||
    existsSync(path.join(workspaceRoot, "vite.config.ts")) ||
    existsSync(path.join(workspaceRoot, "vite.config.mjs"))
  ) {
    return false;
  }

  const pkg = readPackageJsonShape(workspaceRoot);
  if (packageJsonImpliesNodeApp(pkg)) return false;

  const hints = (options?.htmlHints ?? []).filter((p) => /\.html?$/i.test(p));
  for (const hint of hints) {
    const linked = await listHtmlLinkedScripts(workspaceRoot, hint);
    if (linked) return true;
  }

  const linked = await listHtmlLinkedScripts(workspaceRoot);
  return linked !== null;
}
