/** The eight onboarding steps in order, and the moves between them. */

import type { BroughtSummary } from "../import/import-brought.js";

export const ONBOARDING_STEPS = [
  "welcome",
  "model",
  "bring",
  "connectors",
  "tools",
  "style",
  "about",
  "ready"
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export function stepNumber(step: OnboardingStep): number {
  return ONBOARDING_STEPS.indexOf(step) + 1;
}

export function stepAfter(step: OnboardingStep): OnboardingStep {
  return ONBOARDING_STEPS[Math.min(stepNumber(step), ONBOARDING_STEPS.length - 1)] ?? "ready";
}

export function stepBefore(step: OnboardingStep): OnboardingStep {
  return ONBOARDING_STEPS[Math.max(stepNumber(step) - 2, 0)] ?? "welcome";
}

/** What the summary and the next steps know of the earlier picks. */
export interface OnboardingSummary {
  model: { provider: string; model: string } | null;
  connectors: string[];
  /** `AppSettings.chatDisabledTools` as the tools step edits it. */
  disabledTools: string[];
  /** What the bring step kept from other assistants; null until it kept something. */
  brought: BroughtSummary | null;
}

export const EMPTY_SUMMARY: OnboardingSummary = {
  model: null,
  connectors: [],
  disabledTools: [],
  brought: null
};

/** How onboarding ends: back to the shell, or into a space. */
export type OnboardingExit =
  | { kind: "welcome" }
  | { kind: "space"; surface: "code" | "chat" | "design"; prompt: string };
