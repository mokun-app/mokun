/**
 * Per-submit attachment preparation for the send composer — one place that
 * turns admitted attachments into what this turn's model gets:
 *
 *   resume re-admission → vision plan (does the chat's model see pixels?) →
 *   page previews (tool lane, only for a model that sees them) → one water-
 *   filled inline allocation shared by DOC_CONTEXT and the manifest targets.
 *
 * Two regimes, one path: every budget comes from the live window / image
 * policy / model profile; nothing here branches on serving class.
 */

import type { AttachmentPort, ReadmitFailure } from "../../attachments/attachment-types.js";
import type { AttachmentCitationSource } from "../presentation/formatters/attachment-citations.js";
import type { ImageAttachment } from "../../image/types.js";
import { DEFAULT_IMAGE_BUDGET_POLICY } from "../../image/types.js";
import { DOCUMENT_VISION_MAX_IMAGES } from "../../tools/document/page-render.js";
import { selectImagePayloadCandidates } from "../../image/image-payload-builder.js";
import { resolveServingModelRuntimeProfile } from "../../models/model-runtime-profile.js";
import { resolveEffectiveVisionSupport } from "../../models/vision-serving-capability.js";
import {
  capabilityIdentityFromDescriptor,
  getServingModelDescriptor
} from "../../models/serving-model-registry.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { attachDocumentVisionPreviews } from "../../tools/document/vision-preview.js";
import {
  collectAttachmentEvidenceTargets,
  TEXT_ONLY_VISION_LIMITATION,
  type AttachmentEvidenceTarget
} from "../attachment-evidence-policy.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { DocumentAttachmentContext } from "./composer-resume.js";
import {
  allocateDocumentTokenBudgets,
  buildDocumentContextMessage
} from "../document-attachment-context.js";
import type { SendComposerHost } from "./send-composer-host.js";
import type { OrchestratorTurnInput } from "./send-composer-turn-input.js";
import { designSelectionsOf } from "../../design/design-selection-write-scope.js";

export interface PreparedTurnAttachments {
  /** User images + page previews the model may receive as pixels. */
  imageAttachments: ImageAttachment[];
  /** User images only (store thumbnails, manifest rows). */
  userImageAttachments: ImageAttachment[];
  documents: DocumentAttachmentContext[];
  documentContext: ProviderMessage | null;
  evidenceTargets: AttachmentEvidenceTarget[];
  failures: ReadmitFailure[];
  /** Registry ids re-admitted for this run (release after it settles). */
  releaseIds: string[];
  /** Citable attachments (`A1`, …) for the answer's source chips. */
  citationSources: AttachmentCitationSource[];
}

/**
 * The chat's own model reads every image — there is no separate vision model.
 * A model that cannot see pixels gets the attachment through the manifest; a
 * document page preview is enrichment and is skipped then.
 */
async function mainSeesPixels(host: SendComposerHost): Promise<boolean> {
  const model = await host.deps.selectionStore.getModelForRole(
    "main",
    host.store.getState().activeModel
  );
  const gateway = host.deps.gatewayForRole?.("main") ?? host.deps.gateway;
  const provider = gateway.getProviderIdentity?.();
  const endpoint = gateway.getEndpointUrl?.();
  const identity = capabilityIdentityFromDescriptor(
    getServingModelDescriptor(endpoint, model.modelId),
    {
      ...(provider ? { provider } : {}),
      ...(endpoint ? { endpointUrl: endpoint } : {})
    }
  );
  return resolveEffectiveVisionSupport(
    model.modelId,
    resolveServingModelRuntimeProfile(model.modelId, identity).supportsVision,
    identity
  );
}

/** What the orchestrator turn takes from the prepared attachments as facts about the submit. */
export function turnAttachmentFacts(
  prepared: PreparedTurnAttachments
): Pick<
  OrchestratorTurnInput,
  | "attachmentEvidenceTargets"
  | "attachmentUntrustedContents"
  | "designSelections"
  | "attachmentCitationSources"
> {
  return {
    attachmentEvidenceTargets: prepared.evidenceTargets,
    attachmentCitationSources: prepared.citationSources,
    attachmentUntrustedContents: prepared.documents.map((document) => document.text),
    designSelections: designSelectionsOf(prepared.documents.map((document) => document.reference))
  };
}

async function readmitResumedTurn(
  attachments: AttachmentPort | undefined,
  state: AgentState
): Promise<{
  images: ImageAttachment[];
  documents: DocumentAttachmentContext[];
  failures: ReadmitFailure[];
  ids: string[];
}> {
  const lastUser = [...state.messages].reverse().find((message) => message.role === "user");
  if (!lastUser || !attachments) return { images: [], documents: [], failures: [], ids: [] };
  if (!lastUser.attachmentPaths?.length && !lastUser.documentAttachments?.length) {
    return { images: [], documents: [], failures: [], ids: [] };
  }
  return attachments.readmitStored(state.sessionId, {
    ...(lastUser.attachmentPaths ? { attachmentPaths: lastUser.attachmentPaths } : {}),
    ...(lastUser.documentAttachments ? { documentAttachments: lastUser.documentAttachments } : {})
  });
}

/**
 * One citation label per document of this submit. A picture gets none: it shows above the answer
 * already, and a source that only names it again is noise under every answer about a photo.
 */
function labelDocuments(documents: DocumentAttachmentContext[]): {
  documents: DocumentAttachmentContext[];
  citationSources: AttachmentCitationSource[];
} {
  const labelled = documents.map((doc, index) => ({ ...doc, sourceLabel: `A${index + 1}` }));
  const citationSources = labelled.flatMap((doc) =>
    doc.originalPath
      ? [
          {
            label: doc.sourceLabel,
            filename: doc.filename,
            path: doc.originalPath,
            ...(doc.units ? { units: doc.units } : {})
          }
        ]
      : []
  );
  return { documents: labelled, citationSources };
}

/** The user's pictures plus page previews of vision-capable documents, when the host can attach them. */
async function withDocumentVisionPreviews(
  host: SendComposerHost,
  sessionId: string,
  documents: DocumentAttachmentContext[],
  userImages: ImageAttachment[]
): Promise<ImageAttachment[]> {
  if (!host.deps.attachImageFromPath) return userImages;
  const previews = await attachDocumentVisionPreviews({
    documents,
    existingImages: userImages,
    sessionId,
    workspaceRoot: host.deps.workspaceRoot,
    attachImageFromPath: host.deps.attachImageFromPath,
    maxPreviews: DOCUMENT_VISION_MAX_IMAGES
  });
  return previews.length > 0 ? [...userImages, ...previews] : userImages;
}

function turnEvidenceTargets(
  host: SendComposerHost,
  turn: {
    documents: DocumentAttachmentContext[];
    userImages: ImageAttachment[];
    supportsVision: boolean;
    deliveredIds: ReadonlySet<string>;
    budgets: ReturnType<typeof allocateDocumentTokenBudgets>;
    maxPromptTokens: number | undefined;
  }
) {
  const { documents, userImages, supportsVision, deliveredIds, budgets, maxPromptTokens } = turn;
  return collectAttachmentEvidenceTargets({
    workspaceRoot: host.deps.workspaceRoot,
    documents: documents.map((doc) => ({
      ...doc,
      // Page pixels for a document only count when this model sees them.
      visionCapable: supportsVision && doc.visionCapable === true
    })),
    images: userImages.map((image) => ({
      ...image,
      visionCapable: deliveredIds.has(image.id),
      ...(supportsVision ? {} : { limitation: TEXT_ONLY_VISION_LIMITATION })
    })),
    budgets,
    ...(maxPromptTokens !== undefined ? { maxPromptTokens } : {})
  });
}

export async function prepareTurnAttachments(
  host: SendComposerHost,
  input: {
    state: AgentState;
    isResume: boolean;
    imageAttachments: ImageAttachment[];
    documentAttachments: DocumentAttachmentContext[];
    failures: ReadmitFailure[];
  }
): Promise<PreparedTurnAttachments> {
  let userImages = input.imageAttachments;
  let documents = input.documentAttachments;
  const failures = [...input.failures];
  const releaseIds: string[] = [];

  // A resume carries no in-memory attachments; re-admit the interrupted turn's
  // files from their durable paths. A gone or changed file becomes a manifest
  // row the model must report — it never answers blind.
  if (input.isResume && userImages.length === 0 && documents.length === 0) {
    const readmitted = await readmitResumedTurn(host.deps.attachments, input.state);
    userImages = readmitted.images;
    documents = readmitted.documents;
    failures.push(...readmitted.failures);
    releaseIds.push(...readmitted.ids);
  }

  const labelled = labelDocuments(documents);
  documents = labelled.documents;
  const citationSources = labelled.citationSources;

  const hasRenderableDocument = documents.some((doc) => doc.visionCapable === true);
  const plan = {
    supportsVision: (userImages.length > 0 || hasRenderableDocument) && (await mainSeesPixels(host))
  };

  const imagePolicy = host.deps.getImagePolicy?.() ?? DEFAULT_IMAGE_BUDGET_POLICY;
  const imageAttachments =
    plan.supportsVision && hasRenderableDocument
      ? await withDocumentVisionPreviews(host, input.state.sessionId, documents, userImages)
      : userImages;

  const deliveredIds = plan.supportsVision
    ? new Set(
        selectImagePayloadCandidates({
          attachments: imageAttachments,
          policy: imagePolicy
        }).attachments.map((image) => image.id)
      )
    : new Set<string>();

  const maxPromptTokens = host.deps.getMaxPromptTokens?.();
  const budgets = allocateDocumentTokenBudgets(documents, maxPromptTokens);
  const documentContext = buildDocumentContextMessage(documents, {
    workspaceRoot: host.deps.workspaceRoot,
    budgets,
    ...(maxPromptTokens !== undefined ? { maxPromptTokens } : {})
  });
  const evidenceTargets = await turnEvidenceTargets(host, {
    documents,
    userImages,
    supportsVision: plan.supportsVision,
    deliveredIds,
    budgets,
    maxPromptTokens
  });

  return {
    imageAttachments: plan.supportsVision ? imageAttachments : userImages,
    userImageAttachments: userImages,
    documents,
    documentContext,
    evidenceTargets,
    failures,
    releaseIds,
    citationSources
  };
}
