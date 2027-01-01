/**
 * Transient dialog composition: the project trust sheet and the voice terms. These sit above the shell dialog (Settings,
 * `AppShellModal`) so a verdict asked mid-run is never hidden behind it.
 * Permission and ask-user prompts are not dialogs: like Swift
 * `ChatInputView` they render inline in the composer (`chat-pane-node.tsx`).
 */

import type { ReactElement } from "react";
import type { ThemeMode } from "../ui/theme/tokens.js";
import { ProjectTrustDialog } from "../features/interactions/ProjectTrustDialog.js";
import type { ProjectTrustQueue } from "./use-project-trust.js";
import { ToastHost } from "../ui/primitives/ToastHost.js";
import { SpeechConsentDialog } from "../features/talk/SpeechConsentDialog.js";
import { useReadAloudFailureToast } from "../features/talk/use-read-aloud-failure-toast.js";

export interface AppDialogsProps {
  mode: ThemeMode;
  projectTrust: ProjectTrustQueue;
}

export function AppDialogs({ mode, projectTrust }: AppDialogsProps): ReactElement {
  useReadAloudFailureToast();
  return (
    <>
      <ToastHost mode={mode} />
      <SpeechConsentDialog mode={mode} />
      {projectTrust.presented ? (
        <ProjectTrustDialog
          mode={mode}
          projectName={projectTrust.projectName}
          waiting={projectTrust.waiting}
          found={projectTrust.found}
          busy={projectTrust.busy}
          error={projectTrust.error}
          onStart={(choice) => void projectTrust.start(choice)}
          onBlock={(choice) => void projectTrust.block(choice)}
          onClose={projectTrust.dismiss}
        />
      ) : null}
    </>
  );
}
