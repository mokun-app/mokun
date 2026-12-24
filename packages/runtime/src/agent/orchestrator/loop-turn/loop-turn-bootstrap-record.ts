import type { SubmitBootstrapTelemetry } from "../../bootstrap-timing.js";
import type { LiveSessionPeer } from "../../../tools/workspace-write/session-write-conflict.js";

/** What the submit start produced for the run: project layer, map switches, timings, session peers. */
export class LoopBootstrapRecord {
  private layerText = "";
  private layerBlocks: readonly string[] = [];
  private layerBlockIds: readonly string[] = [];
  private timing: SubmitBootstrapTelemetry | undefined = undefined;
  private projectMap = false;
  private repoContextMap = false;
  private implementationPlan = false;
  private peers: LiveSessionPeer[] | undefined = undefined;

  /** Byte-stable project-layer text for prompt-stability (set at bootstrap). */
  get projectLayerText(): string {
    return this.layerText;
  }

  /** The same blocks as committed (re-appended once after a mid-submit compaction). */
  get projectLayerBlocks(): readonly string[] {
    return this.layerBlocks;
  }

  /** Project-layer ids parallel to `projectLayerBlocks` (live re-render after compaction). */
  get projectLayerBlockIds(): readonly string[] {
    return this.layerBlockIds;
  }

  /** Per-phase bootstrap timings for this submit. */
  get bootstrapTiming(): SubmitBootstrapTelemetry | undefined {
    return this.timing;
  }

  /** Whether a project map backs this submit. */
  get projectMapEnabled(): boolean {
    return this.projectMap;
  }

  /** Whether the repo context map block was committed. */
  get repoContextMapEnabled(): boolean {
    return this.repoContextMap;
  }

  /** Whether the submit seeded an implementation plan. */
  get implementationPlanEnabled(): boolean {
    return this.implementationPlan;
  }

  /**
   * Other live sessions in this checkout, read once when the submit starts so
   * the session context stays byte-identical while they keep writing.
   */
  get liveSessionPeers(): LiveSessionPeer[] | undefined {
    return this.peers;
  }

  /** Records the project layer exactly as the submit start committed it. */
  commitProjectLayer(layer: {
    text: string;
    blocks: readonly string[];
    blockIds: readonly string[];
  }): void {
    this.layerText = layer.text;
    this.layerBlocks = layer.blocks;
    this.layerBlockIds = layer.blockIds;
  }

  /** Records the bootstrap timings finished so far. */
  setTiming(timing: SubmitBootstrapTelemetry): void {
    this.timing = timing;
  }

  /** Records that a project map backs this submit. */
  enableProjectMap(): void {
    this.projectMap = true;
  }

  /** Records that the repo context map block was committed. */
  enableRepoContextMap(): void {
    this.repoContextMap = true;
  }

  /** Records that the submit seeded an implementation plan. */
  enableImplementationPlan(): void {
    this.implementationPlan = true;
  }

  /** Stores the peer list the session manifest resolved, so later reads stay byte-identical. */
  freezeLiveSessionPeers(peers: LiveSessionPeer[]): void {
    this.peers = peers;
  }
}
