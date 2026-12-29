/**
 * The Design start page's model chip: the chat composer's own picker over the
 * same selection API (`main` role = the composer pick, its only owner), so a
 * model chosen here is the one the project's chat runs with — no second
 * model store. The thinking level is the one designs on that model run at.
 */

import { useEffect, useState, type JSX } from "react";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { ComposerProfileProvider } from "../features/chat/composer-profile.js";
import { requireDone } from "../application/command-outcome.js";
import { showToast } from "../application/toast-store.js";
import {
  ComposerModelThinkingPicker,
  type ThinkingChoice
} from "../features/chat/ComposerModelThinkingPicker.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { readModelThinking } from "../domain/model-thinking.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type { AppCommands } from "./use-app-commands.js";

type ThinkingStore = Pick<ChatStore, "command" | "executeRaw">;

/** The model's levels with the one designs run at; undefined while unknown or when the model fixes it. */
function useDesignThinking(
  chatStore: ThinkingStore,
  modelId: string | null,
  provider: string | null
): ThinkingChoice | undefined {
  const [choice, setChoice] = useState<ThinkingChoice | undefined>(undefined);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    let current = true;
    if (!modelId) {
      setChoice(undefined);
      return;
    }
    const target = { modelId, ...(provider ? { provider } : {}) };
    void chatStore.executeRaw("getThinkingVariants", target).then((outcome) => {
      if (!current) return;
      const thinking = outcome.kind === "ok" ? readModelThinking(outcome.result) : null;
      setChoice(
        thinking?.designLevelId
          ? { variants: thinking.levels, mode: thinking.designLevelId }
          : undefined
      );
    });
    return () => {
      current = false;
    };
  }, [chatStore, modelId, provider, saved]);
  const onSelect = async (mode: string): Promise<void> => {
    if (!modelId) return;
    try {
      const target = { designModel: modelId, ...(provider ? { provider } : {}) };
      requireDone(await chatStore.command("setChatThinkingMode", { mode, ...target }));
      setSaved((count) => count + 1);
    } catch (cause) {
      showToast(unknownErrorMessage(cause), { isError: true });
    }
  };
  return choice ? { ...choice, onSelect: (mode) => void onSelect(mode) } : undefined;
}

export function DesignModelPicker(props: {
  theme: ThemeMode;
  chatStore: ThinkingStore;
  view: ShellChatView;
  commands: AppCommands;
  openProviders: () => void;
}): JSX.Element {
  const { view, commands } = props;
  const activeModel = commands.settings.activeModel ?? view.models.activeModel;
  const activeProvider = view.models.activeProvider ?? commands.activeProvider;
  const thinking = useDesignThinking(props.chatStore, activeModel ?? null, activeProvider ?? null);
  return (
    <ComposerProfileProvider profile="design">
      <ComposerModelThinkingPicker
        mode={props.theme}
        activeModel={activeModel}
        activeProvider={activeProvider}
        availableModels={commands.settings.availableModels}
        modelOptions={commands.modelOptions}
        onSelectModel={(model, provider) => void commands.selectModel(model, provider)}
        onOpenProviders={props.openProviders}
        thinking={thinking}
        popoverSide="bottom"
      />
    </ComposerProfileProvider>
  );
}
