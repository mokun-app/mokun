/**
 * Generation status presentation — mirrors Swift
 * `GenerationStatusPresentation.swift` (idle phrases; a running call's line comes from its step).
 * Status chrome owns microcopy; tok/s telemetry is intentionally not shown
 * (Swift's line omits "Composing reply…" and tok/s).
 */

import type { ShownGenerationPhase } from "@mokun/runtime/ipc/browser";
import type { SubmitTopic } from "./submit-topic.js";
import { uiText } from "../i18n/ui-text.js";

export type GenerationSurface = "chat" | "code";

type PhrasePool =
  | "chat"
  | "code"
  | "creative"
  | "explain"
  | "debug"
  | "design"
  | "data"
  | "plan"
  | "communication"
  | "math"
  | "recipe"
  | "travel"
  | "health"
  | "music"
  | "performance"
  | "test"
  | "ai";

/** One idle-phrase pool in the launch's UI language (`app.domain.generation.phrases.<pool>`). */
function phrasePool(name: PhrasePool): string[] {
  return Object.values(uiText(`app.domain.generation.phrases.${name}`, { returnObjects: true }));
}

export const GENERATION_IDLE_PHRASE_CYCLE_MS = 5_000;

export const CHAT_MODE_PHRASES: readonly string[] = phrasePool("chat");

export const CODE_MODE_PHRASES: readonly string[] = phrasePool("code");

/**
 * The pool a submit topic (runtime `submitTopic`) themes the working line
 * with. Pools no language-free signal can pick ride their surface's general
 * pool (`contracts/idle-phrase-pools.json` pins pools and order).
 */
const TOPIC_POOL: Readonly<Partial<Record<SubmitTopic, readonly string[]>>> = {
  bug: phrasePool("debug"),
  data: phrasePool("data"),
  plan: phrasePool("plan"),
  explain: phrasePool("explain")
};

const CHAT_GENERAL_PHRASES: readonly string[] = [
  ...CHAT_MODE_PHRASES,
  ...phrasePool("creative"),
  ...phrasePool("communication"),
  ...phrasePool("math"),
  ...phrasePool("recipe"),
  ...phrasePool("travel"),
  ...phrasePool("health"),
  ...phrasePool("music")
];

const CODE_GENERAL_PHRASES: readonly string[] = [
  ...CODE_MODE_PHRASES,
  ...phrasePool("design"),
  ...phrasePool("performance"),
  ...phrasePool("test"),
  ...phrasePool("ai")
];

function stablePhraseSeed(text: string): number {
  let partial = 17;
  for (let i = 0; i < text.length; i += 1) {
    partial = (partial * 31 + (text.codePointAt(i) ?? 0)) & 0x7fffffff;
  }
  return partial;
}

/** The picker of `contracts/idle-phrase-picker.json`: the bucket counts from the Unix epoch. */
export function shuffledPhraseIndex(atMs: number, count: number, seed: number): number {
  if (count <= 0) return 0;
  const bucket = Math.floor(atMs / GENERATION_IDLE_PHRASE_CYCLE_MS);
  const mixed = (Math.imul(bucket, 1_103_515_245) + Math.imul(seed, 12_345)) | 0;
  return (mixed & 0x7fffffff) % count;
}

export function generationIdlePhrase(
  atMs: number,
  surface: GenerationSurface = "code",
  topic: SubmitTopic | null = null
): string {
  const themed = topic ? TOPIC_POOL[topic] : undefined;
  if (themed && themed.length > 0) {
    const idx = shuffledPhraseIndex(atMs, themed.length, stablePhraseSeed(topic ?? ""));
    return themed[idx] ?? themed[0]!;
  }
  const phrases = surface === "chat" ? CHAT_GENERAL_PHRASES : CODE_GENERAL_PHRASES;
  const idx = shuffledPhraseIndex(atMs, phrases.length, surface === "chat" ? 7_331 : 19_991);
  return phrases[idx] ?? phrases[0]!;
}

export type GenerationStatusKind =
  | { kind: "hidden" }
  | { kind: "whimsicalIdle" }
  | { kind: "activeTool"; label: string }
  | { kind: "compacting" }
  | { kind: "waitingProvider" }
  | { kind: "loadingModel"; text?: string }
  | { kind: "waitingForModel" }
  | { kind: "prefill"; percent: number }
  | { kind: "awaitingPermission" }
  | { kind: "awaitingInput" }
  | { kind: "failed"; message?: string }
  | { kind: "stopped"; message?: string };

export function resolveGenerationStatus(input: {
  generating: boolean;
  generationPhase?: ShownGenerationPhase | null;
  generationNotice?: string | null;
  /** What the engine says about a load that takes long; the usual words without it. */
  loadingText?: string | null | undefined;
  promptProgress?: number | null;
  /** The running call as its step names it (`runningCallLine`). */
  runningLine?: string | null;
  streamingText?: string | null;
  surface?: GenerationSurface;
  /** A live group header on the rail names what happens now: the line keeps only what needs the reader. */
  railLine?: boolean;
}): GenerationStatusKind {
  const phase = input.generationPhase ?? null;
  if (phase === "failed") {
    return {
      kind: "failed",
      ...(typeof input.generationNotice === "string" ? { message: input.generationNotice } : {})
    };
  }
  if (phase === "stopped") {
    return {
      kind: "stopped",
      ...(typeof input.generationNotice === "string" ? { message: input.generationNotice } : {})
    };
  }
  if (phase === "idle" || (!input.generating && phase !== "compacting")) {
    if (!input.generating) return { kind: "hidden" };
  }
  if (phase === "awaiting_permission") return { kind: "awaitingPermission" };
  if (phase === "awaiting_input") return { kind: "awaitingInput" };
  if (phase === "compacting") return { kind: "compacting" };
  if (phase === "loading_model") {
    return { kind: "loadingModel", ...(input.loadingText ? { text: input.loadingText } : {}) };
  }
  if (phase === "waiting_for_model") return { kind: "waitingForModel" };

  const progress = input.promptProgress;
  if (typeof progress === "number" && progress >= 0 && progress < 1) {
    return { kind: "prefill", percent: Math.min(99, Math.floor(progress * 100)) };
  }
  if (phase === "waiting_provider") return { kind: "waitingProvider" };

  // The live rail header names the running call and the thought; idle and active-tool lines stay out.
  if (input.railLine) return { kind: "hidden" };

  if (input.runningLine) return { kind: "activeTool", label: input.runningLine };

  const streaming = (input.streamingText ?? "").trim();
  if (streaming.length > 0) return { kind: "hidden" };
  if (input.generating) return { kind: "whimsicalIdle" };
  return { kind: "hidden" };
}

export function generationStatusLabel(
  status: GenerationStatusKind,
  atMs: number,
  surface: GenerationSurface,
  topic: SubmitTopic | null
): string | null {
  switch (status.kind) {
    case "hidden":
      return null;
    case "whimsicalIdle":
      return generationIdlePhrase(atMs, surface, topic);
    case "activeTool":
      return status.label;
    case "compacting":
      return uiText("app.domain.generation.status.compacting");
    case "waitingProvider":
      return uiText("app.domain.generation.status.waitingProvider");
    case "loadingModel":
      return status.text ?? uiText("app.domain.generation.status.loadingModel");
    case "waitingForModel":
      return uiText("app.domain.generation.status.waitingForModel");
    case "prefill":
      return uiText("app.domain.generation.status.prefill", { percent: status.percent });
    case "awaitingPermission":
      return uiText("app.domain.generation.status.awaitingPermission");
    case "awaitingInput":
      return uiText("app.domain.generation.status.awaitingInput");
    case "failed":
      return status.message?.trim() || uiText("app.domain.generation.status.failed");
    case "stopped":
      return status.message?.trim() || uiText("app.domain.generation.status.stopped");
    default:
      return null;
  }
}
