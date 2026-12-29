/**
 * The step a design turn is in, decided from structure alone: tool calls and
 * the page draft. One per submit, and the step never goes back within it.
 */

import type { DesignStagePresentation } from "../contracts/design-stage-types.js";
import type { TurnStepSnapshot } from "../contracts/presentation-types.js";
import { CHAT_CODE_VERIFY } from "../tools/chat-tool-groups.js";
import { resolveEffectiveArtifactToolName } from "../tools/artifact/artifact-actions.js";
import { extractWritePathsFromArgs, toolCallWritesFiles } from "../tools/tool-effects.js";
import { DRAFT_TOOL_MODES, draftTargetRef } from "./design-draft-target.js";

/** Whether the call writes an HTML page of the deliverable area under `root`. */
function writesDesignPage(root: string, toolName: string, args: Record<string, unknown>): boolean {
  const handler = resolveEffectiveArtifactToolName(toolName, args);
  if (!Object.hasOwn(DRAFT_TOOL_MODES, handler) && !toolCallWritesFiles(toolName, args)) {
    return false;
  }
  const paths = [args.path, ...extractWritePathsFromArgs(toolName, args)];
  return paths.some(
    (candidate) =>
      typeof candidate === "string" && draftTargetRef(root, handler, candidate) !== null
  );
}

export class DesignStageLatch {
  private stage: DesignStagePresentation["stage"] = "prepare";
  private published: DesignStagePresentation | undefined;

  /**
   * @param root the chat folder the tool paths are relative to.
   * @param change a page of the design existed before the turn.
   */
  constructor(
    private readonly root: string,
    private readonly change: boolean
  ) {}

  /** A page draft is streaming; true when the step moved. */
  notePageDraft(): boolean {
    if (this.stage !== "prepare") return false;
    this.stage = "write";
    return true;
  }

  /** A tool call with its complete arguments; true when the step moved. */
  noteToolCall(toolName: string, args: Record<string, unknown>): boolean {
    if (this.stage === "prepare") {
      return writesDesignPage(this.root, toolName, args) && this.notePageDraft();
    }
    if (this.stage === "check" || !(CHAT_CODE_VERIFY as readonly string[]).includes(toolName)) {
      return false;
    }
    this.stage = "check";
    return true;
  }

  /**
   * What the rail carries for these steps. Before the first write of a design that already has a
   * page there is nothing to show: an answered question must not look like a page being made.
   * The same object while unchanged.
   */
  current(steps: readonly TurnStepSnapshot[]): DesignStagePresentation | undefined {
    if (steps.some((step) => step.designDraft)) this.notePageDraft();
    if (this.stage === "prepare" && this.change) return undefined;
    if (this.published?.stage !== this.stage) {
      this.published = { stage: this.stage, change: this.change };
    }
    return this.published;
  }
}
