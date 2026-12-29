/** What the prompt says about the next message: where it goes, and what goes with it. */

import type { ChatStoreView } from "../../../tauri-gui/src/application/chat-store.js";
import { modelDisplayName } from "../../../tauri-gui/src/domain/model-display-name.js";
import { approvalModeChrome } from "../../../tauri-gui/src/domain/approval-mode.js";
import { uiText } from "../../../tauri-gui/src/i18n/ui-text.js";

import type { App } from "../app.js";
import { HOME_WIDTH } from "./home.js";
import type { PromptFacts } from "./prompt.js";
import { queueRows, type QueueActions } from "./queue.js";
import { plainRows, stacked } from "./rows.js";
import { paint } from "./theme.js";

/** The names the model picker shows; the wire ids only when the runtime lists no name. */
function modelLabel(view: ChatStoreView): string {
  const { activeModel, activeProvider } = view.models;
  if (!activeModel) return "";
  const choice = view.stream.modelChoices?.find(
    (entry) => entry.model === activeModel && entry.provider === activeProvider
  );
  const provider = view.stream.connectedProviders?.find((row) => row.provider === activeProvider);
  const served = choice?.providerLabel ?? provider?.label ?? activeProvider ?? "";
  return `${choice?.displayName ?? modelDisplayName(activeModel)} ${paint.muted(served)}`.trimEnd();
}

/** Mode, model with its provider, and thinking level. The mode that hardly asks stands out. */
export function destination(view: ChatStoreView): string {
  const mode = paint.bold(approvalModeChrome(view.approvalMode).label);
  const thinking = view.models.chatThinkingEffective;
  return [
    view.approvalMode === "full-auto" ? paint.warning(mode) : mode,
    modelLabel(view) || paint.warning("no model · /connect"),
    thinking && thinking !== "off" && thinking !== "none" ? paint.muted(thinking) : ""
  ]
    .filter(Boolean)
    .join(paint.muted("  ·  "));
}

export function promptFacts(app: App, empty: () => boolean, queue: QueueActions): PromptFacts {
  return {
    maxWidth: () => (empty() ? HOME_WIDTH : Infinity),
    placeholder: () => (empty() ? uiText("welcome.codeStart.placeholder") : ""),
    above: (width, typed) => {
      const { editing, files } = app.draft;
      const edited = editing
        ? [
            `${paint.warning(editing.label)} ${paint.muted(`· ${editing.escape ?? "esc keeps it as it was"}`)}`
          ]
        : [];
      return stacked([
        queueRows(app.view().composerQueue, width, !typed && !editing, queue),
        plainRows([
          ...edited,
          ...files.map((file) => `⎘ ${file.filename} ${paint.muted("· /attach")}`)
        ])
      ]);
    },
    status: () => destination(app.view())
  };
}
