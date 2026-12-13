/**
 * What can be done to the shown design page, composed for the preview
 * (`use-design-preview.tsx`): the runtime's design actions and export, Continue
 * in Code, and the Mokun jobs (`use-design-jobs.tsx`).
 * Every action acts on what is shown — the linked file a link led to, not
 * only the pick.
 */

import type { Dispatch, SetStateAction } from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { DesignDevice } from "../domain/design-zoom.js";
import type { DesignExportArtifact } from "../domain/design-export.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import {
  useDesignHandoff,
  type DesignHandoffPort,
  type DesignHandoffWorkspace
} from "./use-design-handoff.js";
import { useDesignJobs } from "./use-design-jobs.js";
import { useDesignPreviewActions } from "./use-design-preview-actions.js";
import type { DesignViewReader } from "./use-design-view.js";

type Page = { sessionId: string; ref: string; modifiedAt?: number } | null;

export function useDesignShownActions(input: {
  chatStore: ChatStore;
  theme: ThemeMode;
  project: ChatProjectSummary | null;
  page: Page;
  version: string | null | undefined;
  connectionId: string | null;
  focusChat: (sessionId: string) => Promise<void>;
  readView: DesignViewReader;
  device: DesignDevice;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  setTabError: (error: string | null) => void;
  exportArtifact: DesignExportArtifact;
  reloadPack: () => Promise<void>;
  chatProjectRoots: ReadonlyArray<string | undefined>;
  handoffPort?: DesignHandoffPort | undefined;
  handoffWorkspace?: DesignHandoffWorkspace | undefined;
  /** A run is going, and why the actions on the page wait (an earlier version or a draft is shown). */
  working: boolean;
  blocked: string | null;
}) {
  const { chatStore, theme, project, page, version, connectionId } = input;
  const projectId = project?.id ?? null;
  const actions = useDesignPreviewActions({
    chatStore,
    projectId,
    connectionId,
    focusChat: input.focusChat,
    exportArtifact: input.exportArtifact,
    onLibraryChanged: input.reloadPack,
    pageKey: page ? `${page.sessionId}/${page.ref}` : null,
    version: version ?? null,
    device: input.device,
    readView: input.readView
  });
  const handoff = useDesignHandoff({
    theme,
    projectId,
    connectionId,
    setShell: input.setShell,
    chatProjectRoots: input.chatProjectRoots,
    port: input.handoffPort,
    workspace: input.handoffWorkspace
  });
  const jobs = useDesignJobs({
    theme,
    target: page ? { sessionId: page.sessionId, ref: page.ref } : null,
    actions,
    busy: input.working,
    blocked: input.blocked
  });
  return { actions, handoff, jobs };
}
