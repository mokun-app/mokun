import type { UserInputStepPhrases } from "./presentation-types.js";

export type UserInputStepKind = "choice" | "text" | "treeSelect" | "fileSelect" | "form";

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

export interface NormalizedUserInputFormField {
  id: string;
  kind: "choice" | "text";
  label: string;
  options?: NormalizedUserInputOption[];
  allowFreeform?: boolean;
  placeholder?: string;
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
  formFields?: NormalizedUserInputFormField[];
  phrases?: UserInputStepPhrases;
}

/** One pause may carry multiple sequential steps (UI asks one after another). */
export interface UserInputRequest {
  id: string;
  steps: UserInputStep[];
}
