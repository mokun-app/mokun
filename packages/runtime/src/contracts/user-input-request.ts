import type { DisplayPhrase } from "./presentation-types.js";

/** A question option's catalog phrases (absent = data, shown as is). */
export interface UserInputOptionPhrases {
  label?: DisplayPhrase;
  description?: DisplayPhrase;
}

/**
 * The catalog phrases behind a question step the runtime itself authors
 * (`pendingUserInput`): runtime-only, never on the wire — each client's frame
 * shows them in its UI language (`ipc/localized-state.ts`).
 */
export interface UserInputStepPhrases {
  question?: DisplayPhrase;
  reason?: DisplayPhrase;
  placeholder?: DisplayPhrase;
  /** By option id. */
  options?: Readonly<Record<string, UserInputOptionPhrases>>;
}

export type UserInputStepKind = "choice" | "text" | "treeSelect" | "fileSelect";

export interface NormalizedUserInputOption {
  id: string;
  label: string;
  description?: string;
}

export interface NormalizedUserInputTreeNode {
  name: string;
  value?: string;
  children?: NormalizedUserInputTreeNode[];
}

export interface UserInputOption {
  id: string;
  label: string;
  description?: string;
}

export interface UserInputStep {
  id: string;
  /** Missing ≡ choice when options exist, else text (legacy callers). */
  kind?: UserInputStepKind;
  question: string;
  reason?: string;
  options: UserInputOption[];
  allowFreeform: boolean;
  multiSelect?: boolean;
  placeholder?: string;
  tree?: NormalizedUserInputTreeNode[];
  allowFiles?: boolean;
  allowDirectories?: boolean;
  phrases?: UserInputStepPhrases;
}

/** One pause may carry multiple sequential steps (UI asks one after another). */
export interface UserInputRequest {
  id: string;
  steps: UserInputStep[];
}
