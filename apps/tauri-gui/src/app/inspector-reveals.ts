import type { AppModel } from "./use-app-model.js";

/** What the chat opens in the inspector beside it. */
export function inspectorReveals({ inspectorCommands, shellLayout }: AppModel) {
  return {
    subAgentInspector: {
      shown: shellLayout.layout.showsRightInspector,
      stop: inspectorCommands.stopSubAgent,
      open: (agentId: string): void => {
        inspectorCommands.openSubAgent(agentId);
        shellLayout.panels.revealInspector();
      }
    },
    showWorkingFolder: (): void => {
      inspectorCommands.selectPanel("folder");
      shellLayout.panels.revealInspector();
    }
  };
}
