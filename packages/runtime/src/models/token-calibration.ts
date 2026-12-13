/**
 * Per-model token calibration plane.
 *
 * Mokun estimates prompt tokens with gpt-tokenizer (o200k_base), but local
 * models use their own tokenizers (Qwen, Llama, Mistral, …) and the serving
 * stack adds chat-template overhead — actual `usage.prompt_tokens` routinely
 * deviates ±10–20% from the estimate. On a 130K prompt budget that error is
 * tens of thousands of tokens: either wasted context or provider rejections.
 *
 * Every provider response already reports the true prompt token count, so this
 * plane maintains two per-model EMAs from the same observation:
 *
 *  - `ratio` = actual / estimated tokens — corrects the o200k estimate.
 *  - `charsPerToken` = prompt chars / actual tokens — the honest answer to
 *    "how many characters fit in a token budget", which char-domain consumers
 *    size against. Real code sits nearer 3.0–3.5, so a fixed 4 would make
 *    those sizes 15–25% too generous.
 *  - `undercount` = how far the calibrated estimate still fell short of the
 *    real count, as a fraction (peak-held, EMA decay). The ratio is an average;
 *    code- and JSON-heavy prompts sit above it, and that residual is what the
 *    completion headroom has to absorb.
 *
 * Observations pair the RAW tokenizer estimate with the provider's count:
 * feeding the already-calibrated estimate back in converges on the square
 * root of the true ratio and leaves the rest as a permanent undercount.
 *
 * Self-correcting, zero extra requests, no tokenizer dependency. Learned values
 * are persisted so a restart resumes from measurement instead of falling back
 * to the family prior.
 */

import path from "node:path";

import { readVersionedStoreOutcomeSync, writeVersionedStore } from "../utils/storage-kit.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

const EMA_ALPHA = 0.3;
const MIN_RATIO = 0.5;
const MAX_RATIO = 2.0;
/** A residual beyond this is a broken sample, not a density difference. */
const MAX_UNDERCOUNT = 0.5;
/**
 * Character-per-token bounds; outside this range the sample is not credible.
 * The floor admits Chinese / Japanese conversations (≈ 1.4 chars/token with
 * o200k, measured 2026-10-07) — at 2.0 they were clamped to a density they
 * never reach, and every char budget derived from it overflowed.
 */
const MIN_CHARS_PER_TOKEN = 1.0;
const MAX_CHARS_PER_TOKEN = 6.0;
/**
 * Ignore small prompts: fixed chat-template overhead dominates the ratio there
 * and would skew the calibration for the large prompts where accuracy matters.
 * @provenance design
 */
const MIN_SAMPLE_TOKENS = 2_000;

/**
 * Cold-start chars/token. Deliberately the historical constant: it keeps
 * behavior identical until a real measurement lands, and AGENTS.md forbids
 * swapping one guessed constant for another. The EMA replaces it after the
 * first observation and persistence keeps it across restarts.
 * @provenance prior
 */
export const DEFAULT_CHARS_PER_TOKEN = 4;

const CALIBRATION_STORE_FILE = "token-calibration.json";
/**
 * Stores below this version are discarded and re-learned: v1 may hold ratios
 * pinned at the 0.5 floor by Anthropic `usage.input_tokens`, which excludes
 * prompt-cache reads and writes (normalized in `provider/provider-usage.ts`).
 */
const CALIBRATION_SCHEMA_VERSION = 2;
const CALIBRATION_STORE_OPTIONS = {
  validate: isCalibrationStoreData,
  migrate: (): CalibrationStoreData => ({})
};
/**
 * Debounce disk writes — observations arrive once per provider response.
 * @provenance design
 */
const PERSIST_DEBOUNCE_MS = 5_000;

export interface ModelTokenCalibration {
  /** actual / estimated prompt tokens. */
  ratio: number;
  /** prompt characters per actual prompt token. */
  charsPerToken: number;
  /** Peak-held fraction by which the calibrated estimate fell short of the real count. */
  undercount?: number;
}

type CalibrationStoreData = Record<string, ModelTokenCalibration>;

const calibrationByModel = new Map<string, ModelTokenCalibration>();

let storePath: string | undefined;
let storeLoaded = false;
let persistTimer: NodeJS.Timeout | undefined;

/**
 * Cold-start priors: measured (tokens_family / tokens_o200k) ratios on mixed
 * English/code prompts, slightly conservative so a fresh session over-budgets
 * rather than overflowing a 130K prompt window. The EMA replaces the prior
 * after the first real usage sample. gpt-oss actually uses o200k → 1.0.
 */
const FAMILY_PRIORS: Array<{ re: RegExp; ratio: number }> = [
  { re: /gpt[-_/ ]*oss/i, ratio: 1.0 },
  { re: /qwen|qwq/i, ratio: 1.05 },
  { re: /llama/i, ratio: 1.06 },
  { re: /gemma/i, ratio: 1.12 },
  { re: /mistral|devstral|magistral|ministral|leanstral/i, ratio: 1.12 },
  { re: /glm/i, ratio: 1.05 },
  { re: /deepseek/i, ratio: 1.05 },
  { re: /kimi/i, ratio: 1.05 },
  { re: /phi/i, ratio: 1.08 },
  { re: /granite/i, ratio: 1.08 }
];

function familyPrior(modelId: string): number {
  for (const { re, ratio } of FAMILY_PRIORS) {
    if (re.test(modelId)) return ratio;
  }
  return 1;
}

function isCalibrationStoreData(value: unknown): value is CalibrationStoreData {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const { ratio, charsPerToken, undercount } = entry as Partial<ModelTokenCalibration>;
    return (
      Number.isFinite(ratio) &&
      Number.isFinite(charsPerToken) &&
      (undercount === undefined || Number.isFinite(undercount))
    );
  });
}

/**
 * Point the calibration plane at a directory (Application Support). Without
 * this the plane still works — it just forgets what it learned on exit.
 * Loading is lazy so tests and short-lived CLI runs pay nothing.
 */
export function configureTokenCalibrationStore(directory: string | undefined): void {
  const next = directory ? path.join(directory, CALIBRATION_STORE_FILE) : undefined;
  if (next === storePath) return;
  storePath = next;
  storeLoaded = false;
}

function ensureStoreLoaded(): void {
  if (storeLoaded || !storePath) return;
  storeLoaded = true;
  const outcome = readVersionedStoreOutcomeSync<CalibrationStoreData>(storePath, {
    schemaVersion: CALIBRATION_SCHEMA_VERSION,
    ...CALIBRATION_STORE_OPTIONS
  });
  if (outcome.state !== "ok") {
    storeLoaded = outcome.state !== "io";
    return;
  }
  for (const [modelId, entry] of Object.entries(outcome.data)) {
    if (calibrationByModel.has(modelId)) continue;
    calibrationByModel.set(modelId, {
      ratio: clamp(entry.ratio, MIN_RATIO, MAX_RATIO),
      charsPerToken: clamp(entry.charsPerToken, MIN_CHARS_PER_TOKEN, MAX_CHARS_PER_TOKEN),
      undercount: clamp(entry.undercount ?? 0, 0, MAX_UNDERCOUNT)
    });
  }
}

function schedulePersist(): void {
  if (!storePath || persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = undefined;
    void flushTokenCalibration();
  }, PERSIST_DEBOUNCE_MS);
  persistTimer.unref?.();
}

/** Optional cache persistence. False reports a refused/failed save; inference keeps working. */
export async function flushTokenCalibration(): Promise<boolean> {
  if (!storePath || calibrationByModel.size === 0) return true;
  const data: CalibrationStoreData = Object.fromEntries(calibrationByModel);
  try {
    await writeVersionedStore(
      storePath,
      CALIBRATION_SCHEMA_VERSION,
      data,
      CALIBRATION_STORE_OPTIONS
    );
    return true;
  } catch (error) {
    noteSuppressedError("token-calibration.flushTokenCalibration", error, "best-effort");
    // Calibration is an optimization, never a hard dependency — a read-only
    // or full disk must not take the agent loop down.
    return false;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolve(modelId: string): ModelTokenCalibration {
  ensureStoreLoaded();
  return (
    calibrationByModel.get(modelId) ?? {
      ratio: familyPrior(modelId),
      charsPerToken: DEFAULT_CHARS_PER_TOKEN
    }
  );
}

/** Multiplier to apply to a gpt-tokenizer estimate for this model (family prior until learned). */
export function getTokenEstimateCalibration(modelId: string): number {
  return resolve(modelId).ratio;
}

/**
 * Fraction of a prompt's calibrated estimate by which the real count has
 * exceeded it (0 until measured). Sizes the completion headroom: the gap grows
 * with the prompt, so a flat slack that suits a 10k prompt is far too small for
 * a 100k one.
 */
export function getTokenEstimateUndercount(modelId: string): number {
  return resolve(modelId).undercount ?? 0;
}

/**
 * Quantization step for {@link getCharsPerToken}.
 *
 * Consumers derive prompt-prefix-affecting thresholds from this value. A raw
 * EMA drifts a little on every observation, which would re-derive those
 * thresholds every turn and churn the KV prefix llama.cpp is trying to reuse —
 * the exact cost this calibration exists to avoid. Snapping to a coarse step
 * means the value only moves when the measurement genuinely shifts.
 * @provenance design
 */
const CHARS_PER_TOKEN_STEP = 0.25;

/**
 * Measured characters per token for this model, for consumers that budget in
 * the character domain. Quantized to {@link CHARS_PER_TOKEN_STEP} so derived
 * thresholds stay byte-stable between turns. Falls back to
 * {@link DEFAULT_CHARS_PER_TOKEN}.
 */
export function getCharsPerToken(modelId: string): number {
  const raw = resolve(modelId).charsPerToken;
  return Math.round(raw / CHARS_PER_TOKEN_STEP) * CHARS_PER_TOKEN_STEP;
}

/**
 * Record one prompt observation for a model. Call with the RAW (uncalibrated)
 * pre-request estimate, the provider-reported prompt tokens — from
 * `usage.prompt_tokens`, or from the count a context-overflow 400 names — and,
 * when known, the character count of the same assembled prompt.
 */
export function recordTokenEstimateObservation(
  modelId: string,
  estimatedTokens: number,
  actualTokens: number,
  promptChars?: number
): void {
  if (!modelId) return;
  if (!Number.isFinite(estimatedTokens) || !Number.isFinite(actualTokens)) return;
  if (estimatedTokens < MIN_SAMPLE_TOKENS || actualTokens <= 0) return;

  const previous = resolve(modelId);
  const observedRatio = clamp(actualTokens / estimatedTokens, MIN_RATIO, MAX_RATIO);
  const hadEntry = calibrationByModel.has(modelId);
  const ratio = hadEntry
    ? previous.ratio + EMA_ALPHA * (observedRatio - previous.ratio)
    : observedRatio;

  let charsPerToken = previous.charsPerToken;
  if (Number.isFinite(promptChars) && (promptChars ?? 0) > 0) {
    const observedChars = clamp(
      promptChars! / actualTokens,
      MIN_CHARS_PER_TOKEN,
      MAX_CHARS_PER_TOKEN
    );
    charsPerToken = hadEntry
      ? previous.charsPerToken + EMA_ALPHA * (observedChars - previous.charsPerToken)
      : observedChars;
  }

  // Residual against the ratio just learned, so it measures what calibration
  // cannot fix: it rises at once and falls at the EMA rate.
  const observedUndercount = clamp(actualTokens / (estimatedTokens * ratio) - 1, 0, MAX_UNDERCOUNT);
  const undercount = Math.max(
    observedUndercount,
    (previous.undercount ?? 0) + EMA_ALPHA * (observedUndercount - (previous.undercount ?? 0))
  );

  calibrationByModel.set(modelId, { ratio, charsPerToken, undercount });
  schedulePersist();
}

/** Test hook — clears all learned calibration and detaches the store. */
export function resetTokenEstimateCalibration(): void {
  calibrationByModel.clear();
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = undefined;
  }
  storePath = undefined;
  storeLoaded = false;
}
