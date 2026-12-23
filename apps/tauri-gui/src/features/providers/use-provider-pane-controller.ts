/**
 * What the pane does when the user acts beyond a field: add a provider (the
 * setup rows, the sheet), remove one after the dialog, and say what failed.
 */

import { useState } from "react";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import type { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import type { Announcer } from "./Announcer.js";
import type { SetupHandlers } from "./AddProviderSheet.js";
import type { ProviderEntry } from "./provider-catalog.js";
import { nothingSetUp } from "./provider-pane-rows.js";
import { removeMessageParts, removePlan } from "./provider-switch-plan.js";
import type { ProviderCommands } from "./use-provider-actions.js";
import type { ProviderPaneModel } from "./use-provider-pane-model.js";
import type { ProviderPaneData } from "./use-provider-pane-data.js";
import type { ProviderSelection } from "./use-provider-selection.js";

export interface ProviderPaneController {
  actionError: string | null;
  setup: SetupHandlers;
  askRemove: (target: ProviderEntry) => void;
}

export function useProviderPaneController(input: {
  data: ProviderPaneData;
  pick: ProviderSelection;
  commands: ProviderCommands;
  model: ProviderPaneModel;
  confirm: ReturnType<typeof useConfirmAlert>;
  announcer: Announcer;
  closeSheet: () => void;
}): ProviderPaneController {
  const { data, pick, commands, model, confirm, announcer } = input;
  const [actionError, setActionError] = useState<string | null>(null);
  const failed = (error: unknown): void => {
    const text = unknownErrorMessage(error) || uiText("providers.view.testFailed");
    setActionError(text);
    announcer.announce(text, true);
  };
  const added = (providerId: string): void => {
    setActionError(null);
    input.closeSheet();
    pick.select({ kind: "provider", providerId });
  };
  const register = (entry: ProviderEntry): void =>
    void commands
      .register(entry)
      .then(() => added(entry.id))
      .catch(failed);

  return {
    actionError,
    setup: {
      onConnectServer: (server) =>
        void commands
          .connectServer(server, nothingSetUp(data.rows))
          .then((id) => (id ? added(id) : undefined))
          .catch(failed),
      onPickPlan: register,
      onPickKeyProvider: register,
      onAddCustom: () => void commands.addCustom().then(added).catch(failed)
    },
    askRemove: (target) => {
      const removal = removePlan(target.id, model.liveProvider, model.choices, model.checked);
      const next = pick.afterRemoval(target.id);
      confirm.ask({
        actionId: "provider.remove",
        title: uiText("providerPane.remove.title", { name: model.nameOf(target.id) }),
        message: removeMessageParts(removal).join("\n"),
        confirmLabel: uiText("providerPane.remove.confirm"),
        onConfirm: () =>
          void commands
            .remove(target)
            .then(() => {
              pick.select(next);
              pick.setLevel("list");
            })
            .catch(failed)
      });
    }
  };
}
