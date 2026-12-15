/**
 * Settings › Import data. What an import brings belongs to the chat runtime, so on the Code tab the
 * page says where it goes and offers the way there.
 */

import type { JSX } from "react";
import { SHELL_MODAL_METRICS } from "../application/derived/shell-modal-metrics.js";
import { SETTINGS_PAGE_MAX_WIDTH } from "../features/settings/settings-metrics.js";
import { uiText } from "../i18n/ui-text.js";
import { PageSkeleton } from "../ui/primitives/PageSkeleton.js";
import { ImportedAssistantsSection } from "./ImportedAssistantsSection.js";
import { PageNote } from "./PageNote.js";
import type { SharedSpaceInput } from "./SharedSpacePages.js";

export function DataImportPage({
  mode,
  surface,
  connected,
  chatStore,
  onOpenChatTab
}: Pick<
  SharedSpaceInput,
  "mode" | "surface" | "connected" | "chatStore" | "onOpenChatTab"
>): JSX.Element {
  if (surface === "code") {
    return (
      <PageNote
        mode={mode}
        text={uiText("importAssistants.settings.chatTabNote")}
        action={{ label: uiText("importAssistants.settings.chatTabSwitch"), run: onOpenChatTab }}
      />
    );
  }
  if (!connected) return <PageSkeleton mode={mode} />;
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
      <div
        style={{
          boxSizing: "border-box",
          maxWidth: SETTINGS_PAGE_MAX_WIDTH + 2 * SHELL_MODAL_METRICS.contentInset,
          display: "flex",
          flexDirection: "column",
          gap: 20,
          padding: `12px ${SHELL_MODAL_METRICS.contentInset}px 24px`
        }}
      >
        <ImportedAssistantsSection mode={mode} chatStore={chatStore} />
      </div>
    </div>
  );
}
