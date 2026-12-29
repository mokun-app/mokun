/**
 * The Design start page's model chip: the chat composer's own picker over the
 * same selection API (`main` role = the composer pick, its only owner), so a
 * model chosen here is the one the project's chat runs with — no second
 * model store. The thinking level is the one designs on that model run at.
 */

import { useCallback, useEffect, useState, type JSX } from "react";
import type { ShellChatView } from "../application/chat-store.js";
import { showToast } from "../application/toast-store.js";
import {
  ComposerModelThinkingPicker,
  type ThinkingChoice
} from "../features/chat/ComposerModelThinkingPicker.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type { AppCommands } from "./use-app-commands.js";

type ThinkingCommands = Pick<AppCommands, "loadThinkingVariants" | "setDesignThinkingMode">;

/** The model's levels with the one designs run at; undefined while unknown or when the model fixes it. */
function useDesignThinking(
  commands: ThinkingCommands,
  modelId: string | null,
  provider: string | null
): ThinkingChoice | undefined {
  const { loadThinkingVariants, setDesignThinkingMode } = commands;
  const [choice, setChoice] = useState<ThinkingChoice | undefined>(undefined);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    let current = true;
    if (!modelId) {
      setChoice(undefined);
      return;
    }
    void loadThinkingVariants({ modelId, ...(provider ? { provider } : {}) }).then((loaded) => {
      if (!current) return;
      setChoice(
        loaded?.controllable && loaded.designLevelId
          ? { variants: loaded.levels, mode: loaded.designLevelId }
          : undefined
      );
    });
    return () => {
      current = false;
    };
  }, [loadThinkingVariants, modelId, provider, saved]);
  const onSelect = useCallback(
    (level: string) => {
      if (!modelId) return;
      setDesignThinkingMode(level, { modelId, ...(provider ? { provider } : {}) }).then(
        () => setSaved((count) => count + 1),
        (cause: unknown) => showToast(unknownErrorMessage(cause), { isError: true })
      );
    },
    [setDesignThinkingMode, modelId, provider]
  );
  return choice ? { ...choice, onSelect } : undefined;
}

export function DesignModelPicker(props: {
  theme: ThemeMode;
  view: ShellChatView;
  commands: AppCommands;
  openProviders: () => void;
}): JSX.Element {
  const { view, commands } = props;
  const activeModel = commands.settings.activeModel ?? view.models.activeModel;
  const activeProvider = view.models.activeProvider ?? commands.activeProvider;
  const thinking = useDesignThinking(commands, activeModel ?? null, activeProvider ?? null);
  return (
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
  );
}
