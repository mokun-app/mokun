/**
 * The submit's event bridge and the live page draft it serves to the design view.
 */

import type { AgentStore } from "../store/agent-store.js";
import type { AttachmentCitationSource } from "../presentation/formatters/attachment-citations.js";
import type { AgentOrchestrator } from "../orchestrator/orchestrator.js";
import { AgentEventBridge } from "../event-bridge/agent-event-bridge.js";
import type { SendComposerHost } from "./send-composer-host.js";
import {
  bindDesignDraft,
  DesignPageDraft,
  type DesignFirstVisibleDraft
} from "../design-page-draft.js";
import { designMomentEvent } from "../../design/design-moments.js";
import { listProjectArtifactPreviews } from "../../chat/chat-artifact-previews.js";
import {
  chatProjectWithManifest,
  readDesignProjectFact
} from "../../tools/artifact/page-medium.js";
import { DesignStageLatch } from "../design-stage.js";

/**
 * A session's live page draft (served by the design view), bound to its store.
 * The chat surface drafts into the deliverable area it owns (`artifacts/`); the
 * code surface only into `.mokun/mockups/`.
 */
export function bindPageDraft(
  store: AgentStore,
  deps: Pick<SendComposerHost["deps"], "workspaceRoot">,
  isChatSurface: boolean,
  onFirstVisible?: (draft: DesignFirstVisibleDraft) => void
): DesignPageDraft {
  const draft = new DesignPageDraft({
    chatRoot: () => deps.workspaceRoot,
    surface: isChatSurface ? "chat" : "code",
    ...(onFirstVisible ? { onFirstVisible } : {})
  });
  bindDesignDraft(store, draft);
  return draft;
}

/** The design step of a submit in a design project's chat; null elsewhere. */
function designStageOf(workspaceRoot: string, isChatSurface: boolean): DesignStageLatch | null {
  if (!isChatSurface || !readDesignProjectFact(workspaceRoot)) return null;
  const project = chatProjectWithManifest(workspaceRoot);
  if (!project) return null;
  const { units } = listProjectArtifactPreviews(project);
  return new DesignStageLatch(workspaceRoot, units.length > 0);
}

export type BridgeHost = Pick<
  SendComposerHost,
  "deps" | "store" | "getEventBridge" | "setEventBridge"
>;

function draftMomentContext(
  host: Pick<BridgeHost, "deps">,
  orchestrator: AgentOrchestrator
): Parameters<typeof designMomentEvent>[1] {
  const servingClass = host.deps.getServingClass?.();
  return {
    ...(servingClass ? { servingClass } : {}),
    ...(orchestrator.submitInput.traceSubmitId
      ? { submitId: orchestrator.submitInput.traceSubmitId }
      : {})
  };
}

/**
 * The submit's own event bridge. Everything the bridge needs for this submit is bound here: a value
 * set on the bridge before this call lands on the one it replaces.
 */
export function attachEventBridge(
  host: BridgeHost,
  orchestrator: AgentOrchestrator,
  epoch: number,
  isChatSurface: boolean,
  submittedAtMs: number,
  citationSources: AttachmentCitationSource[]
): void {
  const prevEventBridge = host.getEventBridge();
  if (prevEventBridge) prevEventBridge.detach();
  const eventBridge = new AgentEventBridge(
    orchestrator,
    host.store,
    epoch,
    {},
    host.deps.getServingContext,
    host.deps.workspaceRoot,
    host.deps.sessionsDir
  );
  eventBridge.setAttachmentCitationSources(citationSources);
  if (host.deps.getPathGrants) eventBridge.fileLinkGrants = host.deps.getPathGrants;
  const checkpoints = host.deps.checkpointManager;
  if (!isChatSurface) {
    eventBridge.runNetChanges = (runId, listed) => checkpoints?.netChanges?.(runId, listed);
  }
  const skillService = host.deps.skillService;
  if (skillService) {
    eventBridge.intermediateFiles = () =>
      skillService.getActiveSkillOutputPolicy().intermediateFiles;
  }
  eventBridge.designDraft = bindPageDraft(host.store, host.deps, isChatSurface, (draft) =>
    orchestrator.traceRecorder?.record(
      designMomentEvent(
        {
          moment: "first_draft",
          variant: `${draft.pageExisted ? "existing" : "new"}_${draft.mode}`,
          outcome: "ok",
          durationMs: draft.at - submittedAtMs
        },
        draftMomentContext(host, orchestrator)
      )
    )
  );
  eventBridge.designStage = designStageOf(host.deps.workspaceRoot, isChatSurface);
  host.setEventBridge(eventBridge);
  eventBridge.attach();

  if (host.deps.resolveAttachments) {
    orchestrator.setResolveAttachments(host.deps.resolveAttachments);
  }
}
