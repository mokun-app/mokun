/**
 * The step a design turn is in, decided from structure alone: tool calls and
 * the page draft. One per submit, and the step never goes back within it.
 */

import fs from "node:fs";
import path from "node:path";
import type { DesignStagePresentation } from "../contracts/design-stage-types.js";
import type { TurnStepSnapshot } from "../contracts/presentation-types.js";
import { CHAT_CODE_VERIFY } from "../tools/chat-tool-groups.js";
import { resolveEffectiveArtifactToolName } from "../tools/artifact/artifact-actions.js";
import { extractWritePathsFromArgs, toolCallWritesFiles } from "../tools/tool-effects.js";
import { DRAFT_TOOL_MODES, draftTargetRef } from "./design-draft-target.js";

/** The HTML page of the deliverable area under `root` the call writes, or null. */
function writtenDesignPage(
  root: string,
  toolName: string,
  args: Record<string, unknown>
): string | null {
  const handler = resolveEffectiveArtifactToolName(toolName, args);
  if (!Object.hasOwn(DRAFT_TOOL_MODES, handler) && !toolCallWritesFiles(toolName, args)) {
    return null;
  }
  for (const candidate of [args.path, ...extractWritePathsFromArgs(toolName, args)]) {
    const ref = typeof candidate === "string" ? draftTargetRef(root, handler, candidate) : null;
    if (ref !== null) return ref;
  }
  return null;
}

export class DesignStageLatch {
  private stage: DesignStagePresentation["stage"] = "prepare";
  private published: DesignStagePresentation | undefined;

  /**
   * @param root the chat folder the tool paths are relative to.
   * @param change a page of the design existed before the turn; the first write then says whether
   * it is that page or a new one beside it.
   */
  constructor(
    private readonly root: string,
    private change: boolean
  ) {}

  /** A draft of the page `ref` is streaming, its file not written yet; true when the step moved. */
  notePageDraft(ref: string): boolean {
    if (this.stage !== "prepare") return false;
    this.stage = "write";
    this.change = this.change && fs.existsSync(path.join(this.root, ref));
    return true;
  }

  /** A tool call with its complete arguments; true when the step moved. */
  noteToolCall(toolName: string, args: Record<string, unknown>): boolean {
    if (this.stage === "prepare") {
      const ref = writtenDesignPage(this.root, toolName, args);
      return ref !== null && this.notePageDraft(ref);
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
    const drafted = steps.find((step) => step.designDraft)?.designDraft;
    if (drafted) this.notePageDraft(drafted.ref);
    if (this.stage === "prepare" && this.change) return undefined;
    if (this.published?.stage !== this.stage) {
      this.published = { stage: this.stage, change: this.change };
    }
    return this.published;
  }
}
