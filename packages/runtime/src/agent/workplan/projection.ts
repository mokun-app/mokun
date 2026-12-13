import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Requirement } from "../evidence/types.js";
import type { HarnessCheckName } from "../slice-acceptance.js";
import type { WorkplanEpoch, WorkplanStep } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

function requirement(id: string, subject: string[], checkRefs: string[]): Requirement {
  return { id, subject, checkRefs, origin: "harness" };
}

async function readJson(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(filePath, "utf8")) as unknown;
  } catch (error) {
    noteSuppressedError("projection.readJson", error, "probe");
    return null;
  }
}

export interface WorkplanStoreProjection {
  steps: WorkplanStep[];
  layout: WorkplanEpoch["layout"];
  goal?: string;
  conventions: string[];
  migratedFrom: string[];
  activeStepId?: string;
  specSources?: string[];
}

/**
 * Canonical projection of legacy plan store *files* into Workplan content.
 * Used only for migrating old workspaces — reads `.mokun/*.json` directly so
 * the deleted agent modules are not required at runtime.
 */
export async function projectWorkplanStores(
  workspaceRoot: string
): Promise<WorkplanStoreProjection> {
  const mokun = path.join(workspaceRoot, ".mokun");
  const [planRaw, sliceRaw, mapRaw, specRaw] = await Promise.all([
    readJson(path.join(mokun, "implementation-plan.json")),
    readJson(path.join(mokun, "slice-plan.json")),
    readJson(path.join(mokun, "project-map.json")),
    readJson(path.join(mokun, "spec-summary.json"))
  ]);

  const migratedFrom: string[] = [];
  const steps: WorkplanStep[] = [];

  const plan = planRaw as {
    steps?: Array<{ id: string; title: string; status?: string; note?: string }>;
  } | null;
  if (plan?.steps?.length) {
    migratedFrom.push("implementation-plan");
    steps.push(
      ...plan.steps.map((step) => ({
        id: step.id,
        title: step.title,
        requirements: [] as Requirement[],
        status:
          step.status === "completed"
            ? ("done" as const)
            : step.status === "in_progress"
              ? ("active" as const)
              : step.status === "cancelled"
                ? ("cancelled" as const)
                : ("pending" as const),
        ...(step.note ? { notes: [step.note] } : {})
      }))
    );
  }

  const slicePlan = sliceRaw as {
    activeIndex?: number;
    slices?: Array<{
      id: string;
      title: string;
      allowedPatterns: string[];
      acceptanceChecks: string[];
      requiredHarnessChecks?: HarnessCheckName[];
    }>;
  } | null;
  if (slicePlan?.slices?.length) {
    migratedFrom.push("slice-plan");
    steps.push(
      ...slicePlan.slices.map((slice) => ({
        id: slice.id,
        title: slice.title,
        requirements: (slice.requiredHarnessChecks ?? []).map((check) =>
          requirement(`slice:${slice.id}:${check}`, [], [check])
        ),
        allowedPatterns: [...slice.allowedPatterns],
        acceptanceChecks: [...slice.acceptanceChecks],
        ...(slice.requiredHarnessChecks
          ? { requiredHarnessChecks: [...slice.requiredHarnessChecks] }
          : {}),
        ...(slice.acceptanceChecks.length ? { notes: slice.acceptanceChecks } : {})
      }))
    );
  }

  const projectMap = mapRaw as {
    conventions?: { naming?: string[] };
    entries?: Array<{
      path: string;
      status: string;
      role?: string;
      note?: string;
      package?: string;
    }>;
  } | null;
  const layout = (projectMap?.entries ?? [])
    .filter((entry) => entry.status === "planned")
    .map(({ path: entryPath, role, note, package: packageName }) => ({
      path: entryPath,
      ...(role ? { role } : {}),
      ...(note ? { note } : {}),
      ...(packageName ? { package: packageName } : {})
    }));
  if (layout.length) migratedFrom.push("project-map");

  const spec = specRaw as {
    goals?: string[];
    sourcePaths?: string[];
  } | null;
  if (spec) migratedFrom.push("spec-summary");

  const activeSlice =
    slicePlan?.slices?.[typeof slicePlan.activeIndex === "number" ? slicePlan.activeIndex : 0];

  return {
    steps,
    layout,
    ...(spec?.goals?.[0] ? { goal: spec.goals[0] } : {}),
    conventions: [...(projectMap?.conventions?.naming ?? [])],
    migratedFrom,
    ...(activeSlice ? { activeStepId: activeSlice.id } : {}),
    ...(spec?.sourcePaths?.length ? { specSources: [...spec.sourcePaths] } : {})
  };
}
