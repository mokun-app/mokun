/** The seven onboarding steps in order, the moves between them, and what counts as done on each. */

import type { Personalization } from "../../domain/personalization.js";
import type { BroughtSummary } from "../import/import-brought.js";

export const ONBOARDING_STEPS = [
  "welcome",
  "model",
  "bring",
  "connect",
  "you",
  "terminal",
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

export interface ChosenModel {
  provider: string;
  model: string;
  /** The catalog's display name, when the catalog knows the provider. */
  providerName?: string;
  /** The model's own name, where its id is not one to show. */
  modelName?: string;
}

/** What the summary and the next steps know of the earlier picks. */
export interface OnboardingSummary {
  model: ChosenModel | null;
  /** The name of a local model that is still downloading; chats can start on it once it is here. */
  arrivingModel: string | null;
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
  arrivingModel: null,
  connectors: [],
  largeToolsOff: 0,
  toolsChanged: false,
  brought: null
};

/**
 * Whether the step has something chosen: its right button then reads "Continue", else "Skip for now".
 * The terminal step offers no choice, because the installation brings the command along.
 */
export function stepSatisfied(
  step: OnboardingStep,
  summary: OnboardingSummary,
  value: Personalization
): boolean {
  switch (step) {
    case "model":
      return summary.model !== null || summary.arrivingModel !== null;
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
    case "terminal":
    case "ready":
      return true;
  }
}

/** How onboarding ends: back to the shell, or into a space. */
export type OnboardingExit =
  { kind: "welcome" } | { kind: "space"; surface: "code" | "chat" | "design"; prompt: string };
