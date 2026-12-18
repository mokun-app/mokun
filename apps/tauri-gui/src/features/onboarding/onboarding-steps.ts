/** The six onboarding steps in order, the moves between them, and what counts as done on each. */

import type { Personalization } from "../../domain/personalization.js";
import type { BroughtSummary } from "../import/import-brought.js";

export const ONBOARDING_STEPS = ["welcome", "model", "bring", "connect", "you", "ready"] as const;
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
  /** `providerName` is the catalog's display name, when the catalog knows the provider. */
  model: { provider: string; model: string; providerName?: string } | null;
  connectors: string[];
  /** How many of the large tools the connect step offers are switched off. */
  largeToolsOff: number;
  /** A tool switch was flipped on the connect step. */
  toolsChanged: boolean;
  /** What the bring step kept from other assistants; null until it kept something. */
  brought: BroughtSummary | null;
}

export const EMPTY_SUMMARY: OnboardingSummary = {
  model: null,
  connectors: [],
  largeToolsOff: 0,
  toolsChanged: false,
  brought: null
};

/** Whether the step has something chosen: its right button then reads "Continue", else "Skip for now". */
export function stepSatisfied(
  step: OnboardingStep,
  summary: OnboardingSummary,
  value: Personalization
): boolean {
  switch (step) {
    case "model":
      return summary.model !== null;
    case "bring":
      return summary.brought !== null;
    case "connect":
      return summary.connectors.length > 0 || summary.toolsChanged;
    case "you":
      return (
        value.preferredName.trim() !== "" ||
        value.aboutUser.trim() !== "" ||
        value.length !== null ||
        value.tone !== null
      );
    case "welcome":
    case "ready":
      return true;
  }
}

/** How onboarding ends: back to the shell, or into a space. */
export type OnboardingExit =
  | { kind: "welcome" }
  | { kind: "space"; surface: "code" | "chat" | "design"; prompt: string };
