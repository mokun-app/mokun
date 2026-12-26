import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";
import type { ServingCapabilityIdentity } from "../../models/request-context-identity.js";
import type { ToolDescriptor } from "../sub-agent.js";
import type { WarmTurnSurface } from "../side-call/warm-side-call.js";
import type { ToolRequestSnapshot } from "../turn/tool-call/tool-snapshot.js";

/** What the model is offered: the wire tool specs with their version, the sub-agent capability set and the surface the last live request sent. */
export class ToolSurfaceState {
  private cachedSpecs: ProviderToolDefinition[] | undefined;
  private cachedSpecsVersion = 0;
  private specsVersion = 0;
  private snapshot: ToolRequestSnapshot | undefined;
  private subAgents: ToolDescriptor[] | undefined;
  private staleAfterCompaction = false;
  private constitution = 0;
  private identity: ServingCapabilityIdentity | undefined;
  private liveSurface: WarmTurnSurface | undefined;

  get cachedToolSpecs(): ProviderToolDefinition[] | undefined {
    return this.cachedSpecs;
  }

  get cachedToolSpecsVersion(): number {
    return this.cachedSpecsVersion;
  }

  get toolSpecsVersion(): number {
    return this.specsVersion;
  }

  get activeToolSnapshot(): ToolRequestSnapshot | undefined {
    return this.snapshot;
  }

  get subAgentTools(): ToolDescriptor[] | undefined {
    return this.subAgents;
  }

  /** Compaction pruned the auto surface; refresh tools before the next frozen schema. */
  get toolSurfaceStaleAfterCompaction(): boolean {
    return this.staleAfterCompaction;
  }

  /**
   * Sanctioned constitution generation (a msg0 rebuild through `updateSystemPrompt`).
   * `PromptStabilityMonitor` re-baselines silently when this bumps; unsanctioned
   * msg0 churn within the same generation still reports as drift.
   */
  get constitutionGeneration(): number {
    return this.constitution;
  }

  /** Serving identity of the last assembled request — where learned wire evidence is keyed. */
  get servingIdentity(): ServingCapabilityIdentity | undefined {
    return this.identity;
  }

  get lastLiveTurnSurface(): WarmTurnSurface | undefined {
    return this.liveSurface;
  }

  /** The sub-agent capability set the session offers. */
  setSubAgentTools(tools: ToolDescriptor[] | undefined): void {
    this.subAgents = tools;
  }

  /** The tool set changed: the next request re-derives its wire specs. */
  invalidateToolSpecs(): void {
    this.specsVersion++;
    this.cachedSpecs = undefined;
  }

  /** The wire specs derived for the current `toolSpecsVersion`. */
  cacheToolSpecs(specs: ProviderToolDefinition[]): void {
    this.cachedSpecs = specs;
    this.cachedSpecsVersion = this.specsVersion;
  }

  /** What the model is offered on the request being assembled. */
  setActiveToolSnapshot(snapshot: ToolRequestSnapshot | undefined): void {
    this.snapshot = snapshot;
  }

  /** A compaction commit made the auto surface stale. */
  markStaleAfterCompaction(): void {
    this.staleAfterCompaction = true;
  }

  /** The stale surface was refreshed (or never was stale). */
  clearStaleAfterCompaction(): void {
    this.staleAfterCompaction = false;
  }

  /** msg0 was rebuilt: the prompt-stability monitor re-baselines. */
  bumpConstitutionGeneration(): void {
    this.constitution += 1;
  }

  /** The serving identity of the gateway the turn's role resolves to. */
  noteServingIdentity(identity: ServingCapabilityIdentity | undefined): void {
    this.identity = identity;
  }

  /** The surface the most recent live request sent. */
  noteLiveTurnSurface(surface: WarmTurnSurface | undefined): void {
    this.liveSurface = surface;
  }
}

/** A host seen through the part of the tool surface a consumer reads or calls. */
export interface ToolSurfaceStateHost<K extends keyof ToolSurfaceState> {
  readonly toolSurface: Pick<ToolSurfaceState, K>;
}
