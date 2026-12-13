/** Soft ceiling for the settings stepper / bad config — not a spawn-count cap. @provenance cap */
export const MAX_CONCURRENT_SUBAGENTS = 16;
export const DEFAULT_CONCURRENT_SUBAGENTS = 2;

export function resolveSubAgentConcurrency(configured?: number): number {
  const fromEnv = Number.parseInt(process.env.MOKUN_MAX_PARALLEL_SUBAGENTS ?? "", 10);
  const requested =
    configured ??
    (Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_CONCURRENT_SUBAGENTS);
  return Math.max(1, Math.min(MAX_CONCURRENT_SUBAGENTS, Math.floor(requested)));
}
