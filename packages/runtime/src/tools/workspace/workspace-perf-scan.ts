import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { looksLikeInteractiveWebSource } from "./interactive-web-guidance.js";
import { prioritizeFindings } from "../finding-priority.js";
import {
  extractRelativeImportSpecifiers,
  relativeImportCandidates
} from "../reference-coherence.js";
import {
  normalizeRelPath,
  resolveCandidateScanPaths,
  TS_JS_FILE_RE
} from "../../workspace/workspace-scan-utils.js";
import { notJudgedField } from "../../workspace/third-party-source.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

const TS_JS_RE = TS_JS_FILE_RE;
const ENTRY_CANDIDATES = [
  "src/main.ts",
  "src/main.tsx",
  "src/index.ts",
  "src/index.tsx",
  "main.ts",
  "index.ts"
];

export type PerfSeverity = "error" | "warning" | "info";

export interface PerfFinding {
  severity: PerfSeverity;
  file: string;
  line?: number;
  rule: string;
  message: string;
  hint?: string;
}

/** The per-line rules: calls that are too expensive for a frame loop. */
function scanHotLineRules(rel: string, lines: string[]): PerfFinding[] {
  const findings: PerfFinding[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;

    if (/\bctx\.filter\s*=/.test(line) || /\bcontext\.filter\s*=/.test(line)) {
      findings.push({
        severity: "error",
        file: rel,
        line: i + 1,
        rule: "no-ctx-filter-in-animation",
        message: "ctx.filter in an animation/render file — extremely expensive inside rAF loops.",
        hint: "Remove filter blur from the hot path; use pre-blurred sprites, radial gradients, or a low-res offscreen pass throttled to ~15fps."
      });
    }

    if (/\bshadowBlur\s*=/.test(line) && /\d{1,3}/.test(line)) {
      findings.push({
        severity: "warning",
        file: rel,
        line: i + 1,
        rule: "no-shadow-blur-in-animation",
        message: "shadowBlur in an animation/render file — costly when applied per frame.",
        hint: "Avoid canvas shadowBlur in hot loops; bake glow into draw style or use a static sprite."
      });
    }
  }
  return findings;
}

function scanAnimationPerfRules(rel: string, content: string): PerfFinding[] {
  if (!looksLikeInteractiveWebSource(content)) return [];

  const findings: PerfFinding[] = scanHotLineRules(rel, content.split(/\r?\n/));

  if (/particleCount\s*[:=]\s*[3-9]\d{3,}/.test(content)) {
    findings.push({
      severity: "warning",
      file: rel,
      rule: "high-default-entity-count",
      message:
        "Default or preset particle/entity count ≥3000 — likely to stutter on typical displays.",
      hint: "Default ≤1500; offer high counts as opt-in presets with adaptive FPS downgrade."
    });
  }

  if (
    /requestAnimationFrame/.test(content) &&
    !/Math\.min\s*\([^)]*dt|delta|frame/i.test(content)
  ) {
    findings.push({
      severity: "info",
      file: rel,
      rule: "missing-delta-clamp",
      message: "requestAnimationFrame present but no obvious delta-time clamp found.",
      hint: "Clamp frame delta (e.g. Math.min(rawDt, 3)) to avoid spiral-of-death on tab switches."
    });
  }

  if (!/\bfps\b|frameTime|framesPerSecond|performance\.now/i.test(content)) {
    findings.push({
      severity: "info",
      file: rel,
      rule: "missing-fps-telemetry",
      message: "Interactive render loop without FPS/frame-time telemetry.",
      hint: "Add a dev FPS overlay or adaptive quality hook and report default preset FPS when finishing."
    });
  }

  const drawLoopMatches = content.match(
    /for\s*\([^)]*\)\s*\{[^}]{0,400}\.(?:arc|fill|stroke|drawImage)\s*\(/g
  );
  if (drawLoopMatches && drawLoopMatches.length >= 2) {
    findings.push({
      severity: "warning",
      file: rel,
      rule: "multiple-draw-loops",
      message:
        "Multiple loops with canvas draw calls in one file — possible double-pass rendering.",
      hint: "Combine into one pass or throttle secondary passes (bloom/glow) to reduced resolution or lower FPS."
    });
  }

  return findings;
}

async function findEntryPoints(workspaceRoot: string): Promise<string[]> {
  const entries: string[] = [];
  for (const candidate of ENTRY_CANDIDATES) {
    try {
      await stat(path.join(workspaceRoot, candidate));
      entries.push(normalizeRelPath(candidate));
    } catch (error) {
      noteSuppressedError("workspace-perf-scan.findEntryPoints#1", error, "probe");
    }
  }

  try {
    const html = await readFile(path.join(workspaceRoot, "index.html"), "utf8");
    const scriptMatch = html.match(/src=["']([^"']+\.[jt]sx?)["']/);
    if (scriptMatch?.[1]) {
      entries.push(normalizeRelPath(scriptMatch[1].replace(/^\//, "")));
    }
  } catch (error) {
    // no index.html
    noteSuppressedError("workspace-perf-scan.findEntryPoints#2", error, "probe");
  }

  return [...new Set(entries)];
}

function findOrphanModules(
  scannedPaths: string[],
  contentsByPath: Map<string, string>,
  entryPoints: string[]
): PerfFinding[] {
  const srcFiles = scannedPaths.filter(
    (p) => p.startsWith("src/") && TS_JS_RE.test(p) && !p.endsWith(".d.ts")
  );
  if (srcFiles.length < 2) return [];

  const available = new Set(srcFiles);
  const reachable = new Set<string>();
  const queue = entryPoints.filter((e) => available.has(e));
  if (queue.length === 0) {
    const fallback = srcFiles.find((p) => /(?:^|\/)main\.(?:tsx?|jsx?)$/.test(p));
    if (fallback) queue.push(fallback);
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (reachable.has(current)) continue;
    reachable.add(current);
    const content = contentsByPath.get(current);
    if (!content) continue;
    for (const spec of extractRelativeImportSpecifiers(content)) {
      const resolved = relativeImportCandidates(current, spec).find((c) => available.has(c));
      if (resolved && !reachable.has(resolved)) queue.push(resolved);
    }
  }

  const findings: PerfFinding[] = [];
  for (const rel of srcFiles) {
    if (reachable.has(rel)) continue;
    const content = contentsByPath.get(rel) ?? "";
    if (!content.includes("export ")) continue;
    findings.push({
      severity: "warning",
      file: rel,
      rule: "orphan-source-module",
      message: "Source file appears unreachable from entry — possible dead code after refactor.",
      hint: "Delete unused modules or wire them into the entry import graph."
    });
  }
  return findings;
}

export interface WorkspacePerfScanOptions {
  workspaceRoot: string;
  paths?: string[];
  maxFiles?: number;
}

export async function workspacePerfScan(options: WorkspacePerfScanOptions): Promise<string> {
  const { workspaceRoot } = options;
  const maxFiles =
    typeof options.maxFiles === "number"
      ? Math.max(1, Math.min(120, Math.floor(options.maxFiles)))
      : 60;

  const requested = Array.isArray(options.paths)
    ? options.paths.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0
      )
    : undefined;

  const { paths: uniquePaths, thirdParty } = await resolveCandidateScanPaths({
    workspaceRoot,
    ...(requested && requested.length > 0 ? { requestedPaths: requested } : {}),
    filePattern: TS_JS_RE,
    maxFiles,
    fallbackLimit: Math.min(maxFiles, 40)
  });

  const findings: PerfFinding[] = [];
  const contentsByPath = new Map<string, string>();
  let interactiveFileCount = 0;

  for (const rel of uniquePaths) {
    let content: string;
    try {
      const abs = path.resolve(workspaceRoot, rel);
      const s = await stat(abs);
      if (!s.isFile()) continue;
      content = await readFile(abs, "utf8");
    } catch (error) {
      findings.push({
        severity: "warning",
        file: rel,
        rule: "unreadable-file",
        message: "File could not be read for perf scan.",
        hint: unknownErrorMessage(error)
      });
      continue;
    }

    contentsByPath.set(rel, content);
    if (looksLikeInteractiveWebSource(content)) interactiveFileCount++;
    findings.push(...scanAnimationPerfRules(rel, content));
  }

  if (interactiveFileCount > 0) {
    const entryPoints = await findEntryPoints(workspaceRoot);
    findings.push(...findOrphanModules(uniquePaths, contentsByPath, entryPoints));
  }

  const errorCount = findings.filter((f) => f.severity === "error").length;
  const warningCount = findings.filter((f) => f.severity === "warning").length;
  const infoCount = findings.filter((f) => f.severity === "info").length;

  return JSON.stringify(
    {
      success: errorCount === 0,
      checked_files: uniquePaths,
      ...notJudgedField(thirdParty),
      interactive_files: interactiveFileCount,
      summary:
        interactiveFileCount === 0
          ? "No interactive animation/canvas patterns detected in scanned files."
          : errorCount === 0 && warningCount === 0
            ? `Perf scan passed (${interactiveFileCount} interactive file(s); ${infoCount} info note(s)).`
            : `${errorCount} error(s), ${warningCount} warning(s), ${infoCount} info note(s) across ${interactiveFileCount} interactive file(s).`,
      findings: prioritizeFindings(findings)
    },
    null,
    2
  );
}
