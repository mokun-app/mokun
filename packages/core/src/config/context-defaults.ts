/**
 * Default prompt/context window in tokens when live discovery has not yet
 * reported a served `n_ctx`.
 *
 * Must stay **at or below** typical local llama.cpp windows. A higher default
 * (e.g. 122_880) produces prompt budgets above the real server context
 * after the safety buffer (~110k vs n_ctx 104k) — compaction sleeps until hard
 * overflow and wipes the KV cache. Live discovery still
 * raises this when the stack reports a larger loaded window (Claude 200k, etc.).
 * @provenance design
 */
export const DEFAULT_MAX_CONTEXT_TOKENS = 65_536;

/**
 * 20 minutes — local models and sub-agent routing need longer wait times.
 * @provenance design
 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 1_200_000;
