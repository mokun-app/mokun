/**
 * Transient dialog composition: the project MCP trust sheet and the voice terms. These sit above the shell dialog (Settings,
 * `AppShellModal`) so a verdict asked mid-run is never hidden behind it.
 * Permission and ask-user prompts are not dialogs: like Swift
 * `ChatInputView` they render inline in the composer (`chat-pane-node.tsx`).
 */

import type { ReactElement } from "react";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { McpTrustDialog } from "../features/interactions/McpTrustDialog.js";
import type { PendingMcpQueue } from "./use-pending-mcp.js";
import { ToastHost } from "../ui/primitives/ToastHost.js";
import { SpeechConsentDialog } from "../features/talk/SpeechConsentDialog.js";
import { useReadAloudFailureToast } from "../features/talk/use-read-aloud-failure-toast.js";

export interface AppDialogsProps {
  mode: ThemeMode;
  mcpQueue: PendingMcpQueue;
}

export function AppDialogs({ mode, mcpQueue }: AppDialogsProps): ReactElement {
  useReadAloudFailureToast();
  return (
    <>
      <ToastHost mode={mode} />
      <SpeechConsentDialog mode={mode} />
      {mcpQueue.presented ? (
        <McpTrustDialog
          mode={mode}
          servers={mcpQueue.pending}
          busy={mcpQueue.busy}
          error={mcpQueue.error}
          onStart={(names) => void mcpQueue.start(names)}
          onBlock={(names) => void mcpQueue.block(names)}
          onClose={mcpQueue.dismiss}
        />
      ) : null}
    </>
  );
}
