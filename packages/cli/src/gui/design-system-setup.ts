// "Set up your design system" in one host-side step: the runtime fetches
// and reads the sources and words the brief (`prepareDesignSystemSetup`);
// this owner of chat projects then creates the `design_system` project and
// attaches the brief files and read-only paths itself, so no client ever
// relays a path it was handed (Tauri CONTRACTS: paths come from grants or
// the host). The two-step path — the client calling
// `addChatProjectBriefFile` / `attachChatProjectReadOnlyPath` with the
// returned paths — works too.
import path from "node:path";
import { prepareDesignSystemSetup, type DesignSystemSetupInput } from "@mokun/runtime";

import {
  attachChatProjectReadOnlyPath,
  createChatProject,
  listChatProjects,
  type ChatProjectSummary
} from "./chat-project-admin.js";
import { addPendingBriefFile } from "./design-brief-delivery.js";

export interface DesignSystemSetupProjectInput extends DesignSystemSetupInput {
  icon?: string;
  color?: string;
}

export async function createDesignSystemSetupProject(
  configDir: string,
  input: DesignSystemSetupProjectInput,
  /** The setup step (tests replace it). */
  prepare: typeof prepareDesignSystemSetup = prepareDesignSystemSetup
): Promise<{
  success: boolean;
  project?: ChatProjectSummary;
  warnings: string[];
  error?: string;
}> {
  const { icon, color, ...setup } = input;
  const prepared = await prepare(setup, { configDir });
  if (!prepared.success) {
    return {
      success: false,
      warnings: prepared.warnings,
      error: prepared.error ?? "The design system could not be prepared."
    };
  }
  const created = createChatProject(configDir, {
    name: input.name,
    ...(icon ? { icon } : {}),
    ...(color ? { color } : {}),
    design: { outputType: "design_system" },
    brief: prepared.brief
  });
  const warnings = [...prepared.warnings];
  for (const file of prepared.files) {
    const added = addPendingBriefFile(configDir, created.id, { path: file });
    if (!added.success) warnings.push(`${path.basename(file)}: ${added.error}`);
  }
  for (const root of prepared.readOnlyPaths) {
    const attached = attachChatProjectReadOnlyPath(configDir, created.id, root);
    if (!attached.success) warnings.push(`${root}: ${attached.error ?? "not attached"}`);
  }
  const project = listChatProjects(configDir).find((row) => row.id === created.id) ?? created;
  return { success: true, project, warnings };
}
