import { createHash } from "node:crypto";

/**
 * Invariant check: the prompt prefix is an API. Layers 1–3
 * (constitution/system prompt, project layer, submit-frozen memory, frozen
 * tool schemas) must stay byte-stable within one submit — both a correctness
 * property (small models act on what they see) and a performance property
 * (KV-cache prefix reuse on local providers). This monitor asserts the
 * invariant instead of hoping: every layer is fingerprinted at first use per
 * submit, and any later drift inside the same submit (and same sanctioned
 * generation) is reported.
 */
export type PromptLayer =
  | "constitution"
  | "project"
  | "memory"
  | "tool_schemas"
  | "template_kwargs";

export interface PromptLayerDrift {
  layer: PromptLayer;
  previousHash: string;
  currentHash: string;
}

interface LayerBaseline {
  hash: string;
  generation: number;
}

export class PromptStabilityMonitor {
  private readonly baseline = new Map<PromptLayer, LayerBaseline>();

  /** Layers may legitimately change across submits — reset the baselines. */
  beginSubmit(): void {
    this.baseline.clear();
  }

  /** Provider/model/template boundaries invalidate cross-context prefix baselines. */
  resetForContextIdentity(): void {
    this.baseline.clear();
  }

  /**
   * Fingerprint a layer for this turn. A `generation` bump (e.g. the tool-spec
   * freeze re-deriving after enable_mcp_server / load_skill) is a sanctioned
   * change and re-baselines silently; a changed byte stream within the same
   * generation is drift and gets reported.
   */
  observe(layer: PromptLayer, content: string, generation = 0): PromptLayerDrift | null {
    const hash = createHash("sha256").update(content).digest("hex").slice(0, 16);
    const previous = this.baseline.get(layer);
    if (!previous || previous.generation !== generation) {
      this.baseline.set(layer, { hash, generation });
      return null;
    }
    if (previous.hash === hash) return null;
    this.baseline.set(layer, { hash, generation });
    return { layer, previousHash: previous.hash, currentHash: hash };
  }
}
