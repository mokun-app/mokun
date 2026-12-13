/**
 * The open design as its chat column shows it (header, "Start with context"),
 * assembled from the tab's owners — out of `use-design-tab.tsx`.
 */

import type { WireMessage } from "../application/chat-stream-reducer.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { DesignPackView } from "../domain/design-catalog.js";
import type { DesignCreate } from "./use-design-create.js";
import type { useDesignSetup } from "./use-design-setup.js";
import type {
  DesignProjectPage,
  DesignSystemImportPort,
  DesignTabInput
} from "./use-design-tab.js";

export function designProjectPage(input: {
  project: ChatProjectSummary | null;
  pack: DesignPackView;
  /** An explicit design-system switch in the open project. */
  switchSystem: (designSystem: string | null) => void;
  created: Pick<DesignCreate, "importDesignSystem">;
  setup: Pick<ReturnType<typeof useDesignSetup>, "linkRepository">;
  designSystemImport: DesignSystemImportPort | undefined;
  designSetup: DesignTabInput["designSetup"];
}): DesignProjectPage | null {
  const { project, pack, switchSystem } = input;
  if (!project) return null;
  const outputType = pack.outputTypes.find((type) => type.id === project.design?.outputType);
  return {
    typeTitle: outputType?.title ?? "",
    icon: project.icon ?? outputType?.icon ?? "palette",
    systems: {
      list: pack.designSystems,
      design: project.design,
      onPick: switchSystem
    },
    ...(input.designSystemImport
      ? {
          onFigma: () =>
            void input.created.importDesignSystem(false).then((id) => {
              if (id) switchSystem(id);
            })
        }
      : {}),
    ...(input.designSetup?.linkRepository
      ? { onGitHub: (url: string) => input.setup.linkRepository(project.id, url) }
      : {})
  };
}

/**
 * The record's `pendingBrief` is the brief on its way; it ends once the
 * design's chat (served, not a project switch in flight) shows a user message.
 */
export function designPendingBrief(
  project: ChatProjectSummary | null,
  servesProject: boolean,
  messages: ReadonlyArray<WireMessage>
): string | null {
  const delivered = servesProject && messages.some((message) => message.role === "user");
  return project && !delivered && typeof project.pendingBrief === "string"
    ? project.pendingBrief.trim() || null
    : null;
}
