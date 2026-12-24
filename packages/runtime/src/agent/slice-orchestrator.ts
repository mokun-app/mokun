/** Technology names that look like `*.js` paths but are not files. */
const TECH_STACK_FILENAME_RE = /^[A-Z][A-Za-z0-9]*\.js$/i;

import { normalizeWorkspaceRelPath } from "../tools/workspace/workspace-scan-utils.js";
import { MENTIONED_FILE_PATH_RE } from "./greenfield-task-detection.js";
import {
  filterPlannableMapPaths,
  isLikelyRealProjectPath as isPlannableProjectPath
} from "./project-map/map-path-sanitizer.js";
import type { HarnessCheckName } from "./slice-acceptance.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { foldForMatch, segmentWords } from "../utils/text-segmentation.js";

export interface WorkSlice {
  id: string;
  title: string;
  /** Simple glob-like patterns: `src/**`, exact paths, or `*` for any */
  allowedPatterns: string[];
  acceptanceChecks: string[];
  /** Machine-checkable harness checks that must pass before advancing. */
  requiredHarnessChecks?: HarnessCheckName[];
}

export interface SlicePlanState {
  slices: WorkSlice[];
  activeIndex: number;
}

/** Mokun harness metadata — always editable regardless of slice scope. */
export function isMokunHarnessPath(relPath: string): boolean {
  const normalized = normalizeWorkspaceRelPath(relPath);
  return normalized === ".mokun" || normalized.startsWith(".mokun/");
}

export function isLikelyRealProjectPath(relPath: string): boolean {
  const candidate = relPath.replace(/^\.\//, "").trim();
  if (!candidate || candidate.includes("..")) return false;
  if (TECH_STACK_FILENAME_RE.test(candidate)) return false;
  return isPlannableProjectPath(candidate);
}

export function extractMentionedPaths(text: string): string[] {
  const paths = new Set<string>();
  for (const match of text.matchAll(MENTIONED_FILE_PATH_RE)) {
    const candidate = match[1]?.replace(/^\.\//, "").trim();
    if (!candidate || !isLikelyRealProjectPath(candidate)) continue;
    paths.add(candidate);
  }
  return filterPlannableMapPaths([...paths]);
}

function matchesPattern(relPath: string, pattern: string): boolean {
  const normalized = relPath.replace(/^\.\//, "");
  if (pattern === "*") return true;
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -3);
    return normalized === prefix || normalized.startsWith(`${prefix}/`);
  }
  if (pattern.includes("*")) {
    const re = new RegExp(`^${pattern.replace(/\*\*/g, ".*").replace(/\*/g, "[^/]*")}$`);
    return re.test(normalized);
  }
  return normalized === pattern || normalized.endsWith(`/${pattern}`);
}

/**
 * Recognizes a persisted two-slice plan of the shape slice-1 foundation /
 * slice-2 polish + repo-wide quality_scan. The harness authors no slices;
 * only `workplan` replan / insert_slice does.
 */
export function isInventedBrownfieldDefaultPlan(slices: readonly WorkSlice[]): boolean {
  if (slices.length !== 2) return false;
  return (
    slices[0]?.title === "Slice 1: foundation & core wiring" &&
    slices[1]?.title === "Slice 2: remaining features & polish"
  );
}

export function getActiveSlice(state: SlicePlanState): WorkSlice | undefined {
  return state.slices[state.activeIndex];
}

/**
 * Does this path fall inside a scope expressed as `allowedPatterns`?
 *
 * Exported so the evidence plane can narrow a query to the paths a workplan
 * step actually concerns, instead of asking about every file the run ever
 * touched. Same matcher the write scope uses — one definition of
 * "inside this step", not two that drift.
 */
export function pathMatchesScopePatterns(
  relPath: string,
  allowedPatterns: readonly string[]
): boolean {
  const normalized = relPath.replace(/^\.\//, "");
  if (isMokunHarnessPath(normalized)) return true;
  return allowedPatterns.some((pattern) => matchesPattern(normalized, pattern));
}

export function isPathAllowedForSlice(relPath: string, slice: WorkSlice): boolean {
  const normalized = relPath.replace(/^\.\//, "");
  if (isMokunHarnessPath(normalized)) return true;
  return slice.allowedPatterns.some((pattern) => matchesPattern(normalized, pattern));
}

export function canAdvanceSlice(state: SlicePlanState): boolean {
  return state.activeIndex < state.slices.length - 1;
}

export function advanceSlice(state: SlicePlanState): SlicePlanState {
  if (state.activeIndex >= state.slices.length - 1) return state;
  return { ...state, activeIndex: state.activeIndex + 1 };
}

/**
 * Model-facing "Done when" lines (rendered by `workplan/render.ts`). The code
 * surface reaches the individual scans through the `workspace_verify_project`
 * frontdoor, so name that and its `checks` ids — never the legacy scan tools.
 * `requiredHarnessChecks` below are internal harness ids, not prose.
 */
const DEFAULT_SLICE_CHECKS = [
  'workspace_verify_project checks ["consistency", "quality"] on changed paths in this slice',
  "workspace_verify_project for this slice"
] as const;

const DEFAULT_SLICE_HARNESS: HarnessCheckName[] = [
  "workspace_consistency_check",
  "workspace_quality_scan",
  "workspace_verify_project"
];

function clampIndex(index: number, length: number): number {
  if (length === 0) return 0;
  return Math.max(0, Math.min(index, length - 1));
}

const EXTENSIONLESS_FILE_NAMES = new Set([
  "makefile",
  "dockerfile",
  "license",
  "justfile",
  "procfile",
  "gemfile",
  "rakefile"
]);

/**
 * A usable slice pattern is a file path or glob: it has a glob char, a file
 * extension (or dotfile segment), or is a well-known extensionless file.
 * Concept prose ("AABB collision", "MeshStandardMaterial", "PointLight/
 * SpotLight") matches none of these.
 */
function looksLikePathPattern(value: string): boolean {
  if (/\s/.test(value)) return false;
  if (value === "*") return true;
  if (/[*?]/.test(value)) return true;
  const basename = value.split("/").pop() ?? value;
  if (basename.includes(".")) return true;
  return EXTENSIONLESS_FILE_NAMES.has(basename.toLowerCase());
}

/**
 * allowed_patterns must be file paths/globs — but local models sometimes fill
 * them with concept prose ("three.js ES modules", "MeshStandardMaterial").
 * Enforcing those as globs blocks EVERY write in the slice. Non-path entries
 * are dropped; when nothing usable remains the slice fails open to ["*"]
 * (scoping is a guide rail, not a security boundary — an over-broad slice
 * beats one that bricks all writes).
 */
export function sanitizeSlicePatterns(raw: unknown): { patterns: string[]; dropped: string[] } {
  if (!Array.isArray(raw)) return { patterns: ["*"], dropped: [] };
  const patterns: string[] = [];
  const dropped: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (looksLikePathPattern(trimmed)) {
      patterns.push(trimmed);
    } else {
      dropped.push(trimmed);
    }
  }
  return { patterns: patterns.length > 0 ? patterns : ["*"], dropped };
}

function normalizeHarnessChecks(raw: unknown): HarnessCheckName[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const allowed = new Set<HarnessCheckName>([
    "workspace_consistency_check",
    "workspace_integration_check",
    "workspace_asset_integration_check",
    "workspace_web_smoke",
    "workspace_browser_verify",
    "behavioral_verify",
    "workspace_verify_project",
    "workspace_package_security_check",
    "workspace_quality_scan",
    "workspace_perf_scan"
  ]);
  const checks = raw.filter(
    (item): item is HarnessCheckName =>
      typeof item === "string" && allowed.has(item as HarnessCheckName)
  );
  return checks.length > 0 ? checks : undefined;
}

export function parseWorkSlice(
  raw: unknown,
  fallbackIndex: number,
  warnings?: string[]
): WorkSlice | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const id =
    typeof record.id === "string" && record.id.trim()
      ? record.id.trim()
      : `slice-${fallbackIndex + 1}`;
  const title =
    typeof record.title === "string" && record.title.trim()
      ? record.title.trim()
      : `Slice ${fallbackIndex + 1}`;
  const { patterns: allowedPatterns, dropped } = sanitizeSlicePatterns(
    record.allowed_patterns ?? record.allowedPatterns
  );
  if (dropped.length > 0 && warnings) {
    warnings.push(
      `Slice "${title}": ignored non-path allowed_patterns (${dropped.map((entry) => `"${entry}"`).join(", ")}). ` +
        `allowed_patterns must be file paths/globs like "src/**" or "pkg/foo.rs". ` +
        `This slice now allows: ${allowedPatterns.join(", ")}.`
    );
  }
  const rawChecks = record.acceptance_checks ?? record.acceptanceChecks;
  const acceptanceChecks = Array.isArray(rawChecks)
    ? rawChecks
        .filter(
          (item: unknown): item is string => typeof item === "string" && item.trim().length > 0
        )
        .map((item: string) => item.trim())
    : [...DEFAULT_SLICE_CHECKS];
  const requiredHarnessChecks =
    normalizeHarnessChecks(record.required_harness_checks ?? record.requiredHarnessChecks) ??
    (allowedPatterns[0] === "*" ? ["workspace_verify_project"] : [...DEFAULT_SLICE_HARNESS]);
  return {
    id,
    title,
    allowedPatterns,
    acceptanceChecks,
    requiredHarnessChecks
  };
}

export function parseWorkSlicesFromArgs(raw: unknown, warnings?: string[]): WorkSlice[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed.startsWith("[")) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        if (Array.isArray(parsed)) list = parsed;
      } catch (error) {
        noteSuppressedError("slice-orchestrator.parseWorkSlicesFromArgs", error, "probe");
      }
    }
  } else if (raw && typeof raw === "object") {
    // Single slice object without wrapping array.
    list = [raw];
  }
  const slices: WorkSlice[] = [];
  for (let i = 0; i < list.length; i++) {
    const parsed = parseWorkSlice(list[i], i, warnings);
    if (parsed) slices.push(parsed);
  }
  return slices;
}

export function insertSlice(
  state: SlicePlanState,
  index: number,
  slice: WorkSlice
): SlicePlanState {
  const at = Math.max(0, Math.min(index, state.slices.length));
  const slices = [...state.slices];
  slices.splice(at, 0, slice);
  let activeIndex = state.activeIndex;
  if (at <= state.activeIndex) activeIndex += 1;
  return { slices, activeIndex: clampIndex(activeIndex, slices.length) };
}

export function replanSlices(
  state: SlicePlanState,
  slices: WorkSlice[],
  options: { activeIndex?: number } = {}
): SlicePlanState {
  if (slices.length === 0) return state;
  // Preserve stable ids across "continue"/replan when the model invents
  // slice1 vs slice-1 or drops punctuation — same class as workplan step-identity.
  const reconciled = reconcileSliceIds(state.slices, slices);
  const activeIndex =
    options.activeIndex !== undefined
      ? clampIndex(options.activeIndex, reconciled.length)
      : clampIndex(state.activeIndex, reconciled.length);
  return { slices: reconciled, activeIndex };
}

/** Letters and digits of every script, folded; empty only for punctuation-only text. */
function normalizeSliceIdToken(value: string): string {
  return segmentWords(foldForMatch(value)).join("");
}

/** Keep prior slice ids when the new plan matches by id-token or title. */
export function reconcileSliceIds(
  previous: readonly WorkSlice[],
  next: readonly WorkSlice[]
): WorkSlice[] {
  if (previous.length === 0) return next.map((slice) => ({ ...slice }));
  const used = new Set<string>();
  return next.map((slice, index) => {
    const token = normalizeSliceIdToken(slice.id);
    const titleToken = normalizeSliceIdToken(slice.title);
    const byId = previous.find(
      (prev) => !used.has(prev.id) && token !== "" && normalizeSliceIdToken(prev.id) === token
    );
    const byTitle = previous.find(
      (prev) =>
        !used.has(prev.id) && titleToken !== "" && normalizeSliceIdToken(prev.title) === titleToken
    );
    const byIndex = previous[index];
    const match =
      byId ??
      byTitle ??
      (byIndex &&
      !used.has(byIndex.id) &&
      ((token !== "" && normalizeSliceIdToken(byIndex.id) === token) ||
        (titleToken !== "" && normalizeSliceIdToken(byIndex.title) === titleToken))
        ? byIndex
        : undefined);
    if (match) {
      used.add(match.id);
      return { ...slice, id: match.id };
    }
    return { ...slice };
  });
}

export function setActiveSliceIndex(state: SlicePlanState, index: number): SlicePlanState {
  return { ...state, activeIndex: clampIndex(index, state.slices.length) };
}

/** The slice plan as the model reads it; the bookkeeping tool is named only when the surface offers it. */
export function formatSlicePlanMessage(
  state: SlicePlanState,
  offeredToolNames?: ReadonlySet<string>
): string {
  if (state.slices.length === 0) {
    return "No slice plan. Use `workplan` with action `replan` if scoped slices are needed — do not invent a foundation/polish pair.";
  }
  const active = getActiveSlice(state);
  const lines = [
    "## SLICE PLAN (harness-enforced)",
    "Work one slice at a time. Do not edit files outside the active slice until it verifies.",
    "If a blocker appears mid-run, call `workplan` with action `insert_slice` or `replan` — do not improvise outside the plan.",
    ""
  ];
  for (let i = 0; i < state.slices.length; i++) {
    const slice = state.slices[i]!;
    const marker =
      i === state.activeIndex ? "→ ACTIVE" : i < state.activeIndex ? "✓ done" : "pending";
    lines.push(`${i + 1}. **${slice.title}** \`id=${slice.id}\` (${marker})`);
    if (slice.allowedPatterns[0] !== "*") {
      lines.push(`   Allowed paths: ${slice.allowedPatterns.join(", ")}`);
    } else {
      lines.push("   Allowed paths: entire workspace (`*`)");
    }
    lines.push(`   Done when: ${slice.acceptanceChecks.join("; ")}`);
  }
  if (active) {
    lines.push(
      "",
      `Current slice: **${active.title}** (\`id=${active.id}\`). ` +
        "Mokun verifies after saves ([AUTO VERIFY]); continue when checks pass for this slice." +
        (offeredToolNames?.has("update_todo_list")
          ? " If you bookkeep, use `update_todo_list`."
          : "")
    );
  }
  return lines.join("\n");
}
