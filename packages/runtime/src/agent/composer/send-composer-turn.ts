// The model turn of one admitted submit: tools, prompt, orchestrator.
import type { SubmitText } from "./send-composer-submit-text.js";
import type { AgentState } from "../../contracts/agent-state.js";
import { prepareTurnAttachments, turnAttachmentFacts } from "./send-composer-attachments.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { SendComposerHost } from "./send-composer-host.js";
import { prepareSubmitTools } from "./send-composer-tool-setup.js";
import { buildTurnPromptContext } from "./send-composer-prompt.js";
import { buildAttachmentEvidenceDirective } from "../attachment-evidence-directive.js";
import { runOrchestratorTurn } from "./send-composer-orchestrator.js";
import { submitUntrustedFields } from "./send-composer-seed.js";

export type SubmitOptionsSettled = SubmitText["submitOptions"];

/** What the model turn of one admitted submit runs on. */
export interface SubmitTurnArgs {
  submittedAtMs: number;
  currentState: AgentState;
  isResume: boolean;
  modelText: string;
  turnAttachments: Awaited<ReturnType<typeof prepareTurnAttachments>>;
  commandContext: string | undefined;
  skillArgumentBinding: string | undefined;
  skillBodies: string[];
  hookContextMessages: ProviderMessage[];
  skillTurnDirectives: string | null;
  skillActive: boolean;
  chatMcpServersOverride: string[] | undefined;
  submitOptions: SubmitOptionsSettled;
  goalPinned: boolean;
  epoch: number;
  userRowId: string | undefined;
}

/** Durable paths of this turn's attachments — registered as untrusted sources. */
export function attachmentSourcePathsOf(
  attachments: Pick<SubmitTurnArgs["turnAttachments"], "userImageAttachments" | "documents">
): string[] {
  return [
    ...attachments.userImageAttachments.map((image) => image.originalPath),
    ...attachments.documents.flatMap((doc) => (doc.originalPath ? [doc.originalPath] : []))
  ];
}

/** Tools, prompt and the orchestrator turn of an admitted submit. */
export async function runSubmitTurn(host: SendComposerHost, args: SubmitTurnArgs): Promise<void> {
  const { turnAttachments, modelText, currentState } = args;
  const toolSetup = await prepareSubmitTools(host, {
    modelText,
    skillActive: args.skillActive,
    ...(args.chatMcpServersOverride ? { chatMcpServersOverride: args.chatMcpServersOverride } : {})
  });

  const promptContext = await buildTurnPromptContext(host, {
    currentState,
    modelText,
    routerTools: toolSetup.routerTools
  });

  // The manifest names only tools this turn actually offers.
  const attachmentEvidenceDirective = buildAttachmentEvidenceDirective(
    turnAttachments.evidenceTargets,
    {
      offeredTools: new Set(toolSetup.routerTools.map((tool) => tool.name)),
      failures: turnAttachments.failures
    }
  );

  await runOrchestratorTurn(host, {
    submittedAtMs: args.submittedAtMs,
    currentState,
    isResume: args.isResume,
    modelText,
    imageAttachments: turnAttachments.imageAttachments,
    routerTools: toolSetup.routerTools,
    subAgentTools: toolSetup.subAgentTools,
    systemPrompt: promptContext.systemPrompt,
    toolContextReminder: promptContext.toolContextReminder,
    promptChanged: promptContext.promptChanged,
    isChatSurface: promptContext.isChatSurface,
    ...promptContext.thinking,
    maxTurns: promptContext.maxTurns,
    commandContext: args.commandContext,
    skillArgumentBinding: args.skillArgumentBinding,
    skillBodies: args.skillBodies,
    hookContextMessages: args.hookContextMessages,
    documentContext: turnAttachments.documentContext,
    skillTurnDirectives: args.skillTurnDirectives,
    attachmentEvidenceDirective,
    ...turnAttachmentFacts(turnAttachments),
    ...submitUntrustedFields(args.submitOptions, modelText),
    attachmentSourcePaths: attachmentSourcePathsOf(turnAttachments),
    epoch: args.epoch,
    userRowId: args.userRowId,
    ...(args.goalPinned ? { goal: true } : {})
  });
}
