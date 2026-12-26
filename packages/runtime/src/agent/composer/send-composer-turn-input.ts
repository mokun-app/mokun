/**
 * The facts of one admitted submit that the orchestrator turn runs on.
 */

import type { ImageAttachment } from "../../image/types.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { AgentState } from "../../contracts/agent-state.js";
import type { ChatThinkingMode } from "../theme.js";
import type { ToolDescriptor } from "../sub-agent.js";
import type { AttachmentEvidenceTarget } from "../attachment-evidence-policy.js";
import type { AttachmentCitationSource } from "../presentation/formatters/attachment-citations.js";
import type { DesignSelection } from "../../design/design-selection-write-scope.js";
import type { SubmitUntrustedInput } from "../provenance/untrusted-content-ledger.js";

export interface OrchestratorTurnInput {
  /** When the submit reached the runtime (`Date.now()`); the clock of the design moments. */
  submittedAtMs?: number;
  currentState: AgentState;
  isResume: boolean;
  modelText: string;
  imageAttachments: ImageAttachment[];
  routerTools: ToolDescriptor[];
  subAgentTools: ToolDescriptor[];
  systemPrompt: string;
  toolContextReminder: string | undefined;
  promptChanged: boolean;
  isChatSurface: boolean;
  chatThinkingMode: ChatThinkingMode;
  /** The level asked for before the model clamped it; the depth nudge reads it. */
  requestedThinkingMode?: ChatThinkingMode;
  reasoningDisableEffort: "none" | "minimal" | undefined;
  maxTurns: number;
  /** Composer command context; a user-invoked one is committed to history by the run entry. */
  commandContext: string | undefined;
  /** `[SKILL ARGUMENTS]` binding of a slash invocation — committed to history by the run entry. */
  skillArgumentBinding: string | undefined;
  /** Delimited bodies of the active skills; the run entry writes the ones history lacks. */
  skillBodies: string[];
  hookContextMessages: ProviderMessage[];
  documentContext: ProviderMessage | null;
  skillTurnDirectives: string | null;
  attachmentEvidenceDirective: string | null;
  attachmentEvidenceTargets: AttachmentEvidenceTarget[];
  /** Citable attachments of this submit (`[A1]` → numbered source); bound to the bridge built for it. */
  attachmentCitationSources: AttachmentCitationSource[];
  /** Page-file selections of this turn's references (`designSelectionsOf`). */
  designSelections: DesignSelection[];
  attachmentUntrustedContents: string[];
  /** Durable paths of this turn's attachments — registered as untrusted sources. */
  attachmentSourcePaths?: string[];
  /** The text of a message another conversation sent — foreign input, noted as untrusted. */
  sessionMessageText?: string;
  /** Outside content the starter of this submit declared (an agent run's folder files / external text). */
  untrustedInput?: SubmitUntrustedInput | undefined;
  epoch: number;
  /** The transcript row this submit added; a resume adds none. */
  userRowId?: string | undefined;
  goal?: boolean;
}
