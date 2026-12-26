// Whether persistent memory runs for a project and which workspaces it reads.
import type { ProjectHost, ProjectContext } from "./project-context.js";
import { resolveMemoryFeatureEnabled } from "../../memory/memory-feature-gate.js";
import type { DesignProjectFact } from "../../tools/artifact/design-project.js";
import type { MemoryProjectScope } from "../../memory/memory-injection-config.js";

/** Persistent memory runs for this project (`memory-feature-gate.ts`): projects always, the Mokun Chat space after the opt-in, designs never. */
export function memoryEnabledFor(
  ctx: Pick<ProjectHost, "isChatMode" | "settings">,
  project: Pick<ProjectContext, "genericChatSpace" | "designProject">
): boolean {
  return resolveMemoryFeatureEnabled({
    isChatMode: ctx.isChatMode,
    genericChatSpace: project.genericChatSpace,
    designProject: project.designProject,
    settings: ctx.settings
  });
}

export function projectDesign(project: ProjectContext): DesignProjectFact | null {
  return project.chat?.design ?? null;
}

/** The project's own workspace plus the linked workspaces it may read — nothing else. */
export function projectMemoryHashes(project: ProjectContext): string[] {
  const linked = project.chat?.memoryWorkspaceHashes ?? project.codeLinks.hashes;
  return [...new Set([project.hash, ...linked])];
}

export function projectMemoryScope(
  ctx: Pick<ProjectHost, "isChatMode" | "settings">,
  project: ProjectContext
): MemoryProjectScope {
  return {
    workspaceHash: project.hash,
    workspaceHashes: projectMemoryHashes(project),
    workspaceLabels: project.chat?.memoryWorkspaceLabels ?? project.codeLinks.labels,
    enabled: memoryEnabledFor(ctx, project)
  };
}
