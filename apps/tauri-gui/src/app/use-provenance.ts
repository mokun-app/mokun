/**
 * The way back from a copied page: the `provenance` chip's words and what its
 * click does (`domain/artifact-provenance.ts` decides both from the runtime's
 * lineage). A chat page opens its chat with the page in the Canvas, a design
 * opens in the Design tab, an app's page opens in the Code tab (this window's
 * workspace) once that tab serves it, the library opens the Library page. It
 * is navigation only: a copy never follows its source.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import type { SetStateAction } from "react";
import {
  persistSurface,
  shellCanvasOpened,
  type AppShellState
} from "../application/app-shell-store.js";
import type { ChatStore } from "../application/chat-store.js";
import type { ShellChatView } from "../application/chat-store-view.js";
import {
  servesRoot,
  shellClientSurfaceSelected,
  shellOpenedInDesign
} from "../application/design-shell.js";
import {
  shellChatDestinationLeft,
  shellChatDestinationOpened
} from "../application/chat-destination.js";
import type { ChatProjectSummary } from "../application/session-store.js";
import type { ArtifactLineageFactsView, ArtifactLineageView } from "../domain/artifact-lineage.js";
import {
  folderKey,
  provenanceText,
  provenanceView,
  type ProvenanceRoute,
  type ProvenanceWorld
} from "../domain/artifact-provenance.js";
import type { ProvenanceChipProps } from "../features/chat/ProvenanceChip.js";
import type { TakeOverRequest } from "./use-take-over.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import { uiText } from "../i18n/ui-text.js";
import { focusChat, type OpenChatContext } from "./open-chat-hit.js";
import { actionError } from "./use-inspector-commands.js";
import { useToChatTab } from "./use-to-chat-tab.js";

/** What a page tells about its links: its lineage (a copy), the runtime's facts, and where it sits (to disconnect it). */
export interface ProvenancePage {
  lineage?: ArtifactLineageView | undefined;
  facts?: ArtifactLineageFactsView | undefined;
  sessionId?: string | undefined;
  ref?: string | undefined;
  /** Shows a page of this page's chat (where "Keep both" leaves its variant). */
  openPage?: ((ref: string) => void) | undefined;
}

/** Builds a page's chip; null for a page with no link to show. */
export type ProvenanceChipper = (page: ProvenancePage) => ProvenanceChipProps | null;

/** The folders the app can reopen (the native recent workspaces) and the one way to reopen one. */
export interface ProvenanceRecents {
  spaces: readonly WelcomeRecentSpace[];
  open: (space: WelcomeRecentSpace) => Promise<void>;
}

export interface ProvenanceInput {
  chatStore: ChatStore;
  view: ShellChatView;
  shell: AppShellState;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  projects: readonly ChatProjectSummary[];
  /** The code workspace this window shows. */
  workspaceRoot: string;
  selectSession: (id: string) => Promise<void>;
  openChatProject: (root: string, name: string) => void;
  /** The native recent workspaces; absent: no native shell, other folders cannot be opened. */
  recents?: ProvenanceRecents | undefined;
  /** Opens the take-over sheet of a copy whose source is newer. */
  takeOver: (request: TakeOverRequest) => void;
}

/** What the client knows about the places a source may lie in. */
export function provenanceWorld(
  projects: readonly ChatProjectSummary[],
  facts: {
    servedRoot: string | null | undefined;
    workspaceRoot: string;
    recents?: readonly WelcomeRecentSpace[] | undefined;
  }
): ProvenanceWorld {
  const chats = projects.filter((project) => !project.design);
  const served = chats.find((project) => servesRoot(facts.servedRoot, project.workspaceRoot));
  return {
    chatProjectIds: new Set(chats.map((project) => project.id)),
    designProjectIds: new Set(projects.filter((project) => project.design).map((p) => p.id)),
    activeChatProjectId: served?.id ?? null,
    codeWorkspace: facts.workspaceRoot,
    recentFolders: facts.recents
      ? new Map(facts.recents.map((space) => [folderKey(space.path), space.id]))
      : null
  };
}

/** The pin a page of the Code tab waits for until that tab serves its folder. */
interface PendingPin {
  root: string;
  file: string;
}

export function useProvenance(input: ProvenanceInput): ProvenanceChipper {
  const { shell, setShell, view, projects, workspaceRoot } = input;
  const latest = useRef(input);
  latest.current = input;
  const toChatTab = useToChatTab({ shell, setShell, view, workspaceRoot, projects });
  const [pin, setPin] = useState<PendingPin | null>(null);
  const servedRoot = view.stream.workspaceRoot;
  const recentSpaces = input.recents?.spaces;

  const follow = useCallback(
    (route: ProvenanceRoute): void => {
      const current = latest.current;
      const context: OpenChatContext = {
        chatStore: current.chatStore,
        inChatTab: current.shell.surface === "chat" && !current.shell.designTab,
        activeProjectId: provenanceWorld(current.projects, {
          servedRoot: current.view.stream.workspaceRoot,
          workspaceRoot: current.workspaceRoot
        }).activeChatProjectId,
        displayedSessionId: current.view.focusedSessionId,
        projects: current.projects,
        selectSession: current.selectSession,
        openChatProject: current.openChatProject,
        leave: () => current.setShell((prev) => shellChatDestinationLeft(prev)),
        toChatTab
      };
      followProvenance(route, {
        setShell: current.setShell,
        focusChat: (sessionId, projectId) => focusChat(context, sessionId, projectId),
        toChatTab,
        pinInCode: setPin,
        openFolder: (recentId) => {
          const space = current.recents?.spaces.find((entry) => entry.id === recentId);
          if (space) void current.recents?.open(space);
        }
      });
    },
    [toChatTab]
  );

  // The Code tab pins the page once its runtime serves the folder (the window's own workspace).
  useEffect(() => {
    if (!pin || shell.surface !== "code" || view.connection !== "ready") return;
    if (!view.focusedSessionId || !servesRoot(servedRoot, pin.root)) return;
    setShell((prev) => shellCanvasOpened(prev, view.focusedSessionId, pin.file));
    setPin(null);
  }, [pin, shell.surface, view.connection, view.focusedSessionId, servedRoot, setShell]);

  const world = useMemo(
    () => provenanceWorld(projects, { servedRoot, workspaceRoot, recents: recentSpaces }),
    [projects, servedRoot, workspaceRoot, recentSpaces]
  );
  const disconnect = useCallback(async (sessionId: string, ref: string): Promise<void> => {
    const outcome = await latest.current.chatStore.executeRaw("disconnectArtifactCopy", {
      sessionId,
      ref
    });
    const error = actionError(outcome, uiText("designFolders.provenance.disconnect"));
    if (error !== null) console.error(`[provenance] disconnect ${ref}: ${error}`);
  }, []);
  return useCallback(
    ({ lineage, facts, sessionId, ref, openPage }) => {
      const view = provenanceView(lineage, facts, world);
      if (!view) return null;
      const copy = lineage && sessionId && ref ? { lineage, sessionId, ref } : null;
      // A newer source is taken over from the sheet; the chip's menu keeps the way to the source.
      const takingOver = view.state === "newer" && view.route && copy;
      const route = view.route;
      return {
        view,
        onOpen: takingOver
          ? () =>
              latest.current.takeOver({
                sessionId: copy.sessionId,
                ref: copy.ref,
                from: provenanceText(copy.lineage.source, "from"),
                openPage
              })
          : follow,
        ...(takingOver && route ? { onShowSource: () => follow(route) } : {}),
        ...(copy ? { onDisconnect: () => void disconnect(copy.sessionId, copy.ref) } : {})
      };
    },
    [world, follow, disconnect]
  );
}

/** What a route needs from the app to be followed. */
export interface ProvenanceNavigation {
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** Show chat `sessionId` of chat project `projectId` in the Chat tab. */
  focusChat: (sessionId: string, projectId: string) => void;
  toChatTab: () => void;
  /** Pin `file` in the Code tab's Canvas once that tab serves `root`. */
  pinInCode: (pin: PendingPin) => void;
  /** Relaunch the window on another folder the app can still open (a native recent). */
  openFolder: (recentId: string) => void;
}

/** Brings the place a route names forward. */
export function followProvenance(route: ProvenanceRoute, nav: ProvenanceNavigation): void {
  switch (route.kind) {
    case "chat":
      // The Canvas pin waits on that chat and shows once it is focused.
      if (route.path) {
        const { sessionId, path } = route;
        nav.setShell((prev) => shellCanvasOpened(prev, sessionId, path));
      }
      nav.focusChat(route.sessionId, route.projectId);
      return;
    case "design":
      persistSurface("design");
      nav.setShell((prev) => shellOpenedInDesign(prev, route.projectId));
      return;
    case "workspace":
      if (route.recentId) {
        persistSurface("code");
        nav.openFolder(route.recentId);
        return;
      }
      persistSurface("code");
      nav.setShell((prev) => shellClientSurfaceSelected(prev, "code"));
      if (route.file) nav.pinInCode({ root: route.root, file: route.file });
      return;
    case "library":
      nav.toChatTab();
      nav.setShell((prev) => shellChatDestinationOpened(prev, "library"));
      return;
  }
}
