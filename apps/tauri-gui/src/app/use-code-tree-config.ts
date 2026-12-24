/**
 * The Code tab's project tree beyond listing (Swift `CodeWorkspaceActions` +
 * `CodeWorkspaceModel`): which folders it shows, what the shell's runtimes of
 * the other folders say (asked when the tree appears, when the list of chats
 * changes and when the folder in front changes — not on a timer), and the
 * routing of a chat or a new chat in another folder: that folder comes to the
 * front (its parked runtime attached, else started), then the chat is
 * focused there. A code runtime serves one workspace; nothing here asks it
 * about another's chat.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { withUnseenCompletions } from "../application/session-activity.js";
import {
  INITIAL_SESSION_STORE,
  catalogReplaced,
  type SessionSummary
} from "../application/session-store.js";
import type { StartRequest } from "../application/start-chat.js";
import { isRecord } from "../domain/is-record.js";
import { showToast } from "../application/toast-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { isSamePath, workspacePathKey } from "../domain/workspace-path.js";
import type { ProjectHomeTab } from "../application/project-home.js";
import { useStableActions } from "../features/chat/stable-actions.js";
import type { CodeTreeConfig } from "../features/sessions/CodeProjectTree.js";
import {
  NO_WORKSPACE_RUNTIMES,
  codeChatActivity,
  readWorkspaceRuntimes,
  type CodeFolder,
  type WorkspaceRuntimes
} from "../features/sessions/code-project-tree.js";
import type { WelcomeRecentSpace } from "../features/welcome/WelcomeRecentSpaceRow.js";
import { uiText } from "../i18n/ui-text.js";
import {
  desktopBridgeAvailable,
  onKeepAliveResync,
  revealWorkspace
} from "../infrastructure/tauri/desktop-bridge.js";
import {
  probeWorkspaceRuntimes,
  sleepWorkspaceRuntime
} from "../infrastructure/tauri/workspace-runtimes-bridge.js";
import type { ShellNodesInput } from "./use-shell-nodes.js";

const NO_SPACES: WelcomeRecentSpace[] = [];
const NO_SESSIONS: SessionSummary[] = [];

/** What to do once the folder a row named is in front: on the first connection after `from`. */
type Pending = {
  from: string | null;
  then:
    | { kind: "focus"; sessionId: string }
    | { kind: "new" }
    | { kind: "start"; request: StartRequest }
    /** The folder's home is already open; the switch only attaches its runtime. */
    | { kind: "home" };
};

/**
 * The connection a folder switch left: the window's catalog still holds that runtime's chats
 * until a newer connection is ready. Told by connection identity, never by comparing a runtime's
 * spelling of the folder with the window's.
 */
function useSwitchingFrom(workspaceRoot: string, connectionId: string | null, ready: boolean) {
  const [left, setLeft] = useState<{ root: string; id: string | null }>({
    root: workspaceRoot,
    id: null
  });
  if (left.root !== workspaceRoot) setLeft({ root: workspaceRoot, id: connectionId });
  return left.id !== null && (!ready || connectionId === left.id);
}

/**
 * The code runtime's every-workspace chat rows (`listSessions({ scope: "all" })`), read only while
 * the tree lists another folder than the one in front, on the same triggers as the probe.
 */
function useWorkspaceChats(
  list: ShellNodesInput["listAllSessions"],
  enabled: boolean,
  ready: boolean,
  workspaceRoot: string,
  listRevision: number
): SessionSummary[] {
  const [rows, setRows] = useState<SessionSummary[]>(NO_SESSIONS);
  // Read through a ref: the caller's function is rebuilt every render.
  const listRef = useRef(list);
  listRef.current = list;
  useEffect(() => {
    const read = listRef.current;
    if (!enabled || !read) {
      setRows(NO_SESSIONS);
      return;
    }
    // A reconnect (a folder switch) keeps the last rows on screen until the runtime answers.
    if (!ready) return;
    let current = true;
    void read().then(
      (outcome) => {
        if (!current || outcome.kind !== "ok" || !isRecord(outcome.result)) return;
        setRows(catalogReplaced(INITIAL_SESSION_STORE, outcome.result.sessions).sessions);
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [enabled, ready, workspaceRoot, listRevision]);
  return rows;
}

/** The probe of the other folders' runtimes, re-asked on the triggers above. */
function useWorkspaceRuntimes(
  enabled: boolean,
  ready: boolean,
  workspaceRoot: string,
  listRevision: number
): { runtimes: WorkspaceRuntimes; refresh: () => void } {
  const [runtimes, setRuntimes] = useState<WorkspaceRuntimes>(NO_WORKSPACE_RUNTIMES);
  const [asked, setAsked] = useState(0);
  const refresh = useCallback(() => setAsked((value) => value + 1), []);
  useEffect(() => {
    if (!enabled) {
      setRuntimes(NO_WORKSPACE_RUNTIMES);
      return;
    }
    let current = true;
    void probeWorkspaceRuntimes().then(
      (raw) => {
        if (current) setRuntimes(readWorkspaceRuntimes(raw));
      },
      () => undefined
    );
    return () => {
      current = false;
    };
  }, [enabled, asked, ready, workspaceRoot, listRevision]);
  // The shell let a parked runtime go (the pool was full): the tree says Asleep again.
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    let stop: (() => void) | null = null;
    void onKeepAliveResync(refresh).then(
      (unlisten) => {
        if (current) stop = unlisten;
        else unlisten();
      },
      () => undefined
    );
    return () => {
      current = false;
      stop?.();
    };
  }, [enabled, refresh]);
  return { runtimes, refresh };
}

export interface CodeTree {
  config: CodeTreeConfig | undefined;
  /** Every row's status: the live one of the folder in front, else the probed one. */
  rowActivity: ReturnType<typeof codeChatActivity>;
  /** Routes a chat of another folder; false leaves the selection to the caller. */
  openChat: (sessionId: string) => boolean;
  /** What a folder's home reads and does beyond the tree. */
  home: CodeHomeSupport;
}

export interface CodeHomeSupport {
  /** A folder's unarchived chats: its runtime's catalog when in front, else the every-workspace rows. */
  chatsOf: (root: string) => SessionSummary[];
  runtimes: WorkspaceRuntimes;
  /** Every row's status: the live one of the folder in front, else the probed one. */
  activity: ReturnType<typeof codeChatActivity>;
  /** The folder the tree lists for `root`, if it does. */
  folderOf: (root: string) => CodeFolder | undefined;
  /** The roots of every folder the tree lists. */
  folderRoots: () => string[];
  /** The instruction file the recents found in the folder (AGENTS.md, …). */
  instructionFile: (root: string) => string | undefined;
  /** Routes a chat of another folder; false leaves the selection to the caller. */
  openChat: (sessionId: string) => boolean;
  /** The folder menu's actions (the tree's own). */
  onReveal: (folder: CodeFolder) => void;
  onCopyPath: (folder: CodeFolder) => void;
  onSleep: (folder: CodeFolder) => void;
  /** Folders whose runtime a terminal tab holds (`TerminalTabStore.heldRoots`). */
  terminalRoots: () => string[];
  onRemove: (folder: CodeFolder) => void;
  /** A new chat in the folder: its runtime attached or started first. */
  onNewChatIn: (folder: CodeFolder) => void;
  /** Brings a sleeping folder's runtime up; its home stays open. */
  onStart: (folder: CodeFolder) => void;
  /** A chat started from the folder's home: its runtime attached or started first. */
  onStartChat: (folder: CodeFolder, request: StartRequest) => Promise<void>;
}

type TreeActions = { onCreateSession: () => void; onOpenInDesign?: (() => void) | undefined };

/** The recents a tree can list: code folders (chat and design rows are the start view's). */
function codeFolders(spaces: readonly WelcomeRecentSpace[]): CodeFolder[] {
  return spaces
    .filter((space) => space.kind === undefined)
    .map((space) => ({
      root: space.path,
      name: space.name,
      recentId: space.id,
      lastOpened: space.lastOpened
    }));
}

/**
 * What a row does with its folder, and the routing to another folder: it comes to the front
 * through its recents lease, then — once a new connection is ready — the chat is focused or a
 * new one started there.
 */
function useCodeTreeRouting(
  input: ShellNodesInput,
  treeSessions: readonly SessionSummary[],
  actions: TreeActions,
  runtimes: WorkspaceRuntimes,
  refresh: () => void
) {
  const { commands, view, workspaceRoot } = input;
  const spaces = input.recentSpaces ?? NO_SPACES;
  const ready = view.connection === "ready";
  const connectionId = view.stream.connectionId;
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    if (!pending || !ready || !connectionId || connectionId === pending.from) return;
    setPending(null);
    input.onDismissModal();
    const { then } = pending;
    if (then.kind === "home") return;
    input.chatDestination?.leave();
    if (then.kind === "focus") void commands.selectSession(then.sessionId);
    else if (then.kind === "start") {
      void commands
        .startChat({ ...then.request, returnToDraft: true })
        .catch((error: unknown) => showToast(unknownErrorMessage(error), { isError: true }));
    } else void commands.createSession();
  }, [pending, ready, connectionId, commands, input]);

  const isActive = (root: string): boolean =>
    workspaceRoot.length > 0 && isSamePath(root, workspaceRoot);
  const bringToFront = (folder: CodeFolder, then: Pending["then"] | null): boolean => {
    const space = spaces.find((entry) => entry.id === folder.recentId);
    if (!space) return false;
    if (then) setPending({ from: connectionId, then });
    input.onOpenRecent?.(space);
    return true;
  };
  // A home opens at once. Its runtime is attached only when one is parked (a sleeping folder
  // reads Asleep with "Start", the Mac's `openHome`); an own runtime is never started by looking.
  const openHome = (folder: CodeFolder, target?: { tab: ProjectHomeTab }): void => {
    input.onDismissModal();
    input.chatDestination?.openCodeHome(folder.root, target);
    if (!isActive(folder.root) && runtimes.pooled.has(workspacePathKey(folder.root))) {
      bringToFront(folder, { kind: "home" });
    }
  };
  const rowActions = useStableActions({
    onOpenProject: (folder: CodeFolder) => openHome(folder),
    onOpenFolderSettings: (root: string) => {
      const folder = codeFolders(spaces).find((entry) => isSamePath(entry.root, root));
      if (folder) openHome(folder, { tab: "settings" });
      else input.chatDestination?.openCodeHome(root, { tab: "settings" });
    },
    onStartHome: (folder: CodeFolder) => {
      // "Start" of a sleeping folder: its runtime comes up, the home stays.
      if (!isActive(folder.root)) bringToFront(folder, { kind: "home" });
    },
    onStartChatHere: async (folder: CodeFolder, request: StartRequest) => {
      if (isActive(folder.root)) {
        await input.commands.startChat(request);
        input.chatDestination?.leave();
      } else if (!bringToFront(folder, { kind: "start", request })) {
        throw new Error(uiText("chat.createdFiles.openFailed", { name: folder.name }));
      }
    },
    onNewChatIn: (folder: CodeFolder) => {
      if (isActive(folder.root)) actions.onCreateSession();
      else bringToFront(folder, { kind: "new" });
    },
    onReveal: (folder: CodeFolder) => {
      if (folder.recentId) void revealWorkspace(folder.recentId).catch(() => undefined);
    },
    onCopyPath: (folder: CodeFolder) => void navigator.clipboard?.writeText(folder.root),
    onSleep: (folder: CodeFolder) => {
      if (isActive(folder.root)) return input.onStopRuntime?.();
      void sleepWorkspaceRuntime(folder.root).then(refresh, () => {
        showToast(uiText("chatTree.code.sleepFailed"), { isError: true });
        refresh();
      });
    },
    onRemove: (folder: CodeFolder) => {
      const space = spaces.find((entry) => entry.id === folder.recentId);
      if (space) input.onRemoveRecent?.(space);
    },
    openChat: (sessionId: string): boolean => {
      const root = treeSessions.find((session) => session.id === sessionId)?.workspaceRoot;
      if (!root || !workspaceRoot || isActive(root)) return false;
      const folder = codeFolders(spaces).find((entry) => isSamePath(entry.root, root));
      return folder ? bringToFront(folder, { kind: "focus", sessionId }) : false;
    }
  });
  return rowActions;
}

export function useCodeTreeConfig(
  input: ShellNodesInput,
  enabled: boolean,
  actions: TreeActions
): CodeTree {
  const { commands, view, workspaceRoot, workspaceName } = input;
  const ready = view.connection === "ready";
  const revision = view.sessionListRevision;
  const native = enabled && desktopBridgeAvailable();
  const { runtimes, refresh } = useWorkspaceRuntimes(native, ready, workspaceRoot, revision);
  const unseen = view.stream.scalars.unseenCompletions;
  const liveActivity = useMemo(
    () => withUnseenCompletions(view.sessionActivity, unseen),
    [view.sessionActivity, unseen]
  );
  const terminalTabs = input.inspectorCommands.terminalTabs;
  const terminalRoots = useCallback(() => terminalTabs?.heldRoots() ?? [], [terminalTabs]);
  const rowActivity = useMemo(
    () => (enabled ? codeChatActivity(liveActivity, runtimes) : liveActivity),
    [enabled, liveActivity, runtimes]
  );
  const spaces = input.recentSpaces ?? NO_SPACES;
  const folders = useMemo(() => codeFolders(spaces), [spaces]);
  const active = useMemo(
    (): CodeFolder | null => (workspaceRoot ? { root: workspaceRoot, name: workspaceName } : null),
    [workspaceRoot, workspaceName]
  );
  const othersListed = folders.some((folder) => !active || !isSamePath(folder.root, active.root));
  const list = input.listAllSessions;
  const treeSessions = useWorkspaceChats(
    list,
    enabled && othersListed,
    ready,
    workspaceRoot,
    revision
  );
  const switching = useSwitchingFrom(workspaceRoot, view.stream.connectionId, ready);
  const activeSessions = switching ? null : commands.sessions.sessions;
  const { openChat, onOpenFolderSettings, onStartHome, onStartChatHere, ...rowActions } =
    useCodeTreeRouting(input, treeSessions, actions, runtimes, refresh);
  const homeDestination = input.chatDestination?.destination;
  const openRoot = homeDestination?.page === "codeHome" ? homeDestination.root : null;
  const chatsOf = useCallback(
    (root: string): SessionSummary[] => {
      const rows =
        workspaceRoot && isSamePath(root, workspaceRoot)
          ? (activeSessions ?? NO_SESSIONS)
          : treeSessions.filter(
              (session) => session.workspaceRoot && isSamePath(session.workspaceRoot, root)
            );
      return rows.filter((session) => session.archivedAt === undefined);
    },
    [workspaceRoot, activeSessions, treeSessions]
  );

  const config = useMemo(
    (): CodeTreeConfig | undefined =>
      enabled
        ? {
            folders,
            active,
            activeSessions,
            sessions: treeSessions,
            runtimes,
            liveActivity,
            platform: input.platform ?? "linux",
            terminalRoots,
            onOpenFolder: input.onOpenFolder,
            onOpenSettings: onOpenFolderSettings,
            openRoot,
            onOpenInDesign: actions.onOpenInDesign,
            ...rowActions
          }
        : undefined,
    [
      enabled,
      folders,
      active,
      activeSessions,
      treeSessions,
      runtimes,
      liveActivity,
      input.platform,
      input.onOpenFolder,
      onOpenFolderSettings,
      openRoot,
      actions.onOpenInDesign,
      rowActions.onOpenProject
    ]
  );
  return {
    config,
    rowActivity,
    openChat: (id) => enabled && openChat(id),
    home: {
      chatsOf,
      runtimes,
      activity: rowActivity,
      folderOf: (root) => folders.find((folder) => isSamePath(folder.root, root)),
      folderRoots: () => folders.map((folder) => folder.root),
      instructionFile: (root) =>
        spaces.find((space) => space.kind === undefined && isSamePath(space.path, root))
          ?.instructionFile,
      openChat: (id) => enabled && openChat(id),
      onReveal: rowActions.onReveal,
      onCopyPath: rowActions.onCopyPath,
      onSleep: rowActions.onSleep,
      terminalRoots,
      onRemove: rowActions.onRemove,
      onNewChatIn: rowActions.onNewChatIn,
      onStart: onStartHome,
      onStartChat: onStartChatHere
    }
  };
}
