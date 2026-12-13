/**
 * The composer's profile: one input that slims the chat
 * composer for a surface whose chat does one job. An open design project's
 * chat is the design's conversation — attach, model and send are the
 * controls (a bare attach button in place of "+", the design-system chip in
 * the mode slot); working folder, skills, MCP, approval mode, thinking, the
 * session meter and dictation stay in the Chat and Code tabs. Design code
 * sets the profile (`ComposerProfileProvider`); the composer parts read it. Nothing here decides what a design may do — the runtime's tool surface
 * for design projects does.
 */

import { createContext, createElement, useContext, type JSX, type ReactNode } from "react";
import { modelDisplayName } from "../../domain/model-display-name.js";
import { uiText } from "../../i18n/ui-text.js";

export type ComposerProfile = "default" | "design";

const ComposerProfileContext = createContext<ComposerProfile>("default");

export function ComposerProfileProvider(props: {
  profile: ComposerProfile;
  children: ReactNode;
}): JSX.Element {
  return createElement(ComposerProfileContext.Provider, { value: props.profile }, props.children);
}

export function useComposerProfile(): ComposerProfile {
  return useContext(ComposerProfileContext);
}

/** How the model picker's trigger reads: a bar pill, or the start page's captioned field. */
export type ModelTriggerLayout = "bar" | "field";

const ModelTriggerLayoutContext = createContext<ModelTriggerLayout>("bar");

export function ModelTriggerLayoutProvider(props: {
  layout: ModelTriggerLayout;
  children: ReactNode;
}): JSX.Element {
  return createElement(ModelTriggerLayoutContext.Provider, { value: props.layout }, props.children);
}

export function useModelTriggerLayout(): ModelTriggerLayout {
  return useContext(ModelTriggerLayoutContext);
}

/** What a profile shows; the default profile is the full composer. */
export interface ComposerProfileControls {
  /** The bar's leading control: the "+" menu, or a bare attach button. */
  addEntry: "menu" | "attach";
  workingFolder: boolean;
  skillsAndMcp: boolean;
  approvalMode: boolean;
  thinking: boolean;
  sessionMeter: boolean;
  dictation: boolean;
  /** Placeholder in place of the whimsical one; null keeps the composer's own. */
  placeholder: string | null;
  /** The model chip's label: a readable name instead of the raw model id. */
  modelLabel: ((model: string) => string) | null;
}

const FULL: ComposerProfileControls = {
  addEntry: "menu",
  workingFolder: true,
  skillsAndMcp: true,
  approvalMode: true,
  thinking: true,
  sessionMeter: true,
  dictation: true,
  placeholder: null,
  modelLabel: null
};

const DESIGN: ComposerProfileControls = {
  addEntry: "attach",
  workingFolder: false,
  skillsAndMcp: false,
  approvalMode: false,
  thinking: false,
  sessionMeter: true,
  dictation: false,
  placeholder: uiText("chat.placeholders.design.describeChange"),
  modelLabel: modelDisplayName
};

export function composerProfileControls(profile: ComposerProfile): ComposerProfileControls {
  return profile === "design" ? DESIGN : FULL;
}

/** The surface's controls narrowed by the profile (the clusters' one input). */
export function profiledSurfaceControls<
  T extends { workingFolder: boolean; skillsAndMcp: boolean; thinking: boolean }
>(controls: T, profile: ComposerProfile): T {
  const shown = composerProfileControls(profile);
  return {
    ...controls,
    workingFolder: controls.workingFolder && shown.workingFolder,
    skillsAndMcp: controls.skillsAndMcp && shown.skillsAndMcp,
    thinking: controls.thinking && shown.thinking
  };
}
