/**
 * What the composer's page commands open outside the composer. `/model` and
 * `/context` open its own panels (`use-composer-model-request.ts`).
 */

import type { CustomizePaneId } from "../application/shell-modal.js";
import type { ComposerCommandPage } from "../domain/composer-commands.js";

export interface ComposerPageTargets {
  commands: { createSession: () => Promise<unknown> };
  dialogs: { presentCustomize: (pane: CustomizePaneId) => void };
  destinations: {
    commands: { leave: () => void; openAgents: () => void };
    searchPalette: { toggle: () => void };
  };
}

export function openComposerPage(page: ComposerCommandPage, to: ComposerPageTargets): void {
  switch (page) {
    case "new-chat":
      to.destinations.commands.leave();
      void to.commands.createSession();
      return;
    case "agents":
      return to.destinations.commands.openAgents();
    case "find-chat":
      return to.destinations.searchPalette.toggle();
    case "model":
    case "context":
      return;
    default:
      return to.dialogs.presentCustomize(page);
  }
}
