/**
 * The Design start page's model chip: the chat composer's own picker over the
 * same selection API (`main` role = the composer pick, its only owner), so a
 * model chosen here is the one the project's chat runs with — no second
 * model store.
 */

import type { JSX } from "react";
import type { ShellChatView } from "../application/chat-store.js";
import { ComposerModelThinkingPicker } from "../features/chat/ComposerModelThinkingPicker.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";

export function designModelPicker(input: {
  theme: ThemeMode;
  view: ShellChatView;
  commands: AppCommands;
  openProviders: () => void;
}): JSX.Element {
  const { view, commands } = input;
  return (
    <ComposerModelThinkingPicker
      mode={input.theme}
      activeModel={commands.settings.activeModel ?? view.models.activeModel}
      activeProvider={view.models.activeProvider ?? commands.activeProvider}
      availableModels={commands.settings.availableModels}
      modelOptions={commands.modelOptions}
      onSelectModel={(model, provider) => void commands.selectModel(model, provider)}
      onOpenProviders={input.openProviders}
      popoverSide="bottom"
    />
  );
}
