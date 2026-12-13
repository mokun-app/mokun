import type { ImageAttachment } from "../../image/types.js";
import type { DesignSelection } from "../../design/design-selection-write-scope.js";
import type { AttachmentEvidenceTarget } from "../attachment-evidence-policy.js";

/** What one submit hands the orchestrator before `execute`: its goal pin, thinking settings, trace identity and attachment facts. */
export class SubmitInputState {
  private goalPinned = false;
  private effort: "none" | "minimal" | undefined;
  private thinkingDemoted = false;
  private submitId = "";
  private attachments: ImageAttachment[] = [];
  private evidenceTargets: AttachmentEvidenceTarget[] = [];
  private selections: DesignSelection[] = [];

  /** Language-free /goal pin for this submit. Not reset by submit-scoped latch reset. */
  get goalThisSubmit(): boolean {
    return this.goalPinned;
  }

  get reasoningDisableEffort(): "none" | "minimal" | undefined {
    return this.effort;
  }

  /** Adaptive fast/off for this submit only — does not flip session `enableThinking`. */
  get thinkingDemotedThisSubmit(): boolean {
    return this.thinkingDemoted;
  }

  get traceSubmitId(): string {
    return this.submitId;
  }

  get traceAttachments(): ImageAttachment[] {
    return this.attachments;
  }

  get attachmentEvidenceTargets(): readonly AttachmentEvidenceTarget[] {
    return this.evidenceTargets;
  }

  /** Page-file selections of this submit's references (set per submit by the composer). */
  get designSelections(): readonly DesignSelection[] {
    return this.selections;
  }

  /** Whether the submit carries the /goal pin. */
  setGoalThisSubmit(pinned: boolean): void {
    this.goalPinned = pinned;
  }

  /** The effort that switches reasoning off for a demoted submit. */
  setReasoningDisableEffort(effort: "none" | "minimal" | undefined): void {
    this.effort = effort;
  }

  /** Whether thinking is demoted for this submit only. */
  setThinkingDemoted(demoted: boolean): void {
    this.thinkingDemoted = demoted;
  }

  /** A run starts: it gets a fresh trace id and its own copy of the message attachments. */
  beginTrace(submitId: string, attachments: ImageAttachment[] | undefined): void {
    this.submitId = submitId;
    this.attachments = attachments ? [...attachments] : [];
  }

  /** The submit's attachment evidence targets, copied so later edits do not reach the caller's. */
  setAttachmentEvidenceTargets(targets: readonly AttachmentEvidenceTarget[]): void {
    this.evidenceTargets = targets.map((target) => ({ ...target }));
  }

  /** The submit's page-file selections. */
  setDesignSelections(selections: DesignSelection[]): void {
    this.selections = selections;
  }
}

/** A host seen through the part of the submit input a consumer reads or calls. */
export interface SubmitInputHost<K extends keyof SubmitInputState> {
  readonly submitInput: Pick<SubmitInputState, K>;
}
