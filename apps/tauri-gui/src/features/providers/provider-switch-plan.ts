/**
 * Which model chats continue on when the one they run on goes away: the same
 * rule the runtime applies on save (the first enabled, non-paused model in
 * `modelChoices` order that is not the one leaving), so the pane can say it
 * before the user confirms. Pure.
 */

import { composerModelDisplayName } from "../../domain/composer-affordances.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ModelChoiceRef } from "../../domain/unavailable-models.js";
import type { EnabledModel } from "./provider-settings-model.js";

export interface SuccessorModel {
  provider: string;
  providerLabel: string;
  model: string;
  /** What the pane shows for it: the readable name, else the id. */
  name: string;
}

/** The picker list, from the runtime's `modelChoices`, else from the checked models. */
export function modelChoicesOrChecked(
  choices: ReadonlyArray<ModelChoiceRef> | null,
  checked: ReadonlyArray<EnabledModel>,
  providerName: (providerId: string) => string
): ModelChoiceRef[] {
  if (choices && choices.length > 0) return [...choices];
  return checked.map((entry) => ({
    provider: entry.provider,
    model: entry.model,
    providerLabel: providerName(entry.provider),
    ...(entry.label ? { displayName: entry.label } : {})
  }));
}

function toSuccessor(choice: ModelChoiceRef): SuccessorModel {
  return {
    provider: choice.provider,
    providerLabel: choice.providerLabel,
    model: choice.model,
    name: choice.displayName ?? composerModelDisplayName(choice.model)
  };
}

/** The first working choice for which `leaving` is false; null when none is left. */
export function successorOf(
  choices: ReadonlyArray<ModelChoiceRef>,
  leaving: (choice: ModelChoiceRef) => boolean
): SuccessorModel | null {
  const next = choices.find((choice) => !choice.paused && !leaving(choice));
  return next ? toSuccessor(next) : null;
}

export type TurnOffPlan =
  { kind: "free" } | { kind: "switch"; successor: SuccessorModel } | { kind: "only" };

/**
 * Turning a model's switch off: free unless chats run on it, then either they
 * continue on a successor (asked once) or it is the only working model and stays on.
 */
export function turnOffPlan(
  target: { provider: string; model: string },
  live: { provider: string; model: string | null },
  choices: ReadonlyArray<ModelChoiceRef>
): TurnOffPlan {
  const runsChats = live.provider === target.provider && live.model === target.model;
  if (!runsChats) return { kind: "free" };
  const successor = successorOf(
    choices,
    (choice) => choice.provider === target.provider && choice.model === target.model
  );
  return successor ? { kind: "switch", successor } : { kind: "only" };
}

export interface RemovePlan {
  /** Checked models that leave the chat menu with the provider. */
  modelCount: number;
  /** Where chats continue, when the provider serves them; null when it does not or nothing is left. */
  successor: SuccessorModel | null;
}

export function removePlan(
  providerId: string,
  liveProviderId: string,
  choices: ReadonlyArray<ModelChoiceRef>,
  checked: ReadonlyArray<EnabledModel>
): RemovePlan {
  const modelCount = checked.filter((entry) => entry.provider === providerId).length;
  const serves = liveProviderId === providerId;
  return {
    modelCount,
    successor: serves ? successorOf(choices, (choice) => choice.provider === providerId) : null
  };
}

/** Where chats continue, for a dialog that takes their model away. */
export const switchText = ({ name, providerLabel }: SuccessorModel): string =>
  uiText("providerPane.remove.switch", { model: name, provider: providerLabel });

/** The lines of the remove dialog: what goes, where chats continue, that it cannot be undone. */
export function removeMessageParts(plan: RemovePlan): string[] {
  return [
    plan.modelCount > 0
      ? uiText("providerPane.remove.models", { count: plan.modelCount })
      : uiText("providerPane.remove.settingsOnly"),
    ...(plan.successor ? [switchText(plan.successor)] : []),
    uiText("providerPane.remove.irreversible")
  ];
}
