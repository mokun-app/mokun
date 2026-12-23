/**
 * The ⌘K search palette's IO: open state with its scope and kind, the search
 * and automations reads (`use-palette-search.ts`) and what choosing a row
 * does — the existing owners only: `openChatHit` (shared with the Archive
 * page), the Library's open plan for artifacts, the Projects / Library /
 * Agents / Archive destinations (an automation opens its editor; Mod+Return
 * runs it through the Automations page's own Run now), Settings at the row's
 * category, `startChat` for "Ask Mokun", and `setSessionArchived` for Restore
 * and for Mod+Backspace Archive (with its Undo line). Called from `useDestinationSurface`, so
 * `App.tsx` only renders `node`. Swift twin: `GlobalSearchHost`
 * (Views/ShellModal.swift).
 */

import type { Dispatch, ReactNode, SetStateAction } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { shellCanvasOpened, type AppShellState } from "../application/app-shell-store.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { AgentView } from "../domain/agents.js";
import type { ArchiveUndo } from "../features/sessions/ArchiveUndoLine.js";
import { SearchPalette } from "../features/search/SearchPalette.js";
import { matchingAutomations, matchingSettings } from "../features/search/search-palette-extras.js";
import {
  availableScopes,
  matchingCommands,
  paletteOpenPlan,
  type PaletteCommandId,
  type SearchHit,
  type SearchKind,
  type SearchResult,
  type SearchScope
} from "../features/search/search-palette-model.js";
import {
  GROUP_KIND,
  paletteRows,
  type PaletteRow
} from "../features/search/search-palette-rows.js";
import {
  paletteOffers,
  type SearchInventory
} from "../features/search/search-palette-inventory.js";
import { tabCounts } from "../features/search/search-palette-totals.js";
import type { SettingsCategoryId } from "../features/settings/settings-categories.js";
import { showToast } from "../application/toast-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import { usePaletteAutomations, usePaletteSearch } from "./use-palette-search.js";
import { shellNewProjectSet } from "../application/shell-project-dialogs.js";
import { requestOnboarding } from "../application/onboarding-store.js";
import { openManagedPath } from "../infrastructure/tauri/desktop-bridge.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { AppCommands } from "./use-app-commands.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import { focusChat, openChatHit, showProject, type OpenChatContext } from "./open-chat-hit.js";
import { uiText } from "../i18n/ui-text.js";

export interface SearchPaletteInput {
  theme: ThemeMode;
  chatStore: ChatStore;
  view: ShellChatView;
  commands: Pick<
    AppCommands,
    "projects" | "selectSession" | "createSession" | "setSessionArchived" | "startChat"
  >;
  shell: Pick<AppShellState, "surface" | "designTab">;
  setShell: Dispatch<SetStateAction<AppShellState>>;
  /** The chat project the Chat tab serves (null: none). */
  activeProjectId: string | null;
  /** The name the "workspace" scope chip carries; null when no workspace is served. */
  workspaceLabel: string | null;
  openChatProject: (root: string, name: string) => void;
  /** The Canvas beside the displayed chat. */
  openCanvas: (path: string) => void;
  destinations: ChatDestinationCommands;
  /** Switches to the Chat tab (Code / Design only) and opens the Archive page. */
  openArchive: () => void;
  /** Switches to the Chat tab when another tab shows. */
  toChatTab: () => void;
  /** Settings, on `category` when given. */
  presentSettings: (category?: string) => void;
  presentCustomize: () => void;
  /** Starts a run of an automation and shows its chat (the Automations page's Run now); the failure, else null. */
  runAutomation: (agent: AgentView) => Promise<string | null>;
  /** The Settings categories this build offers: the palette's Settings group searches only these. */
  settingsCategories: readonly SettingsCategoryId[];
  /** Native platform for the shortcut labels and the archive chord. */
  platform?: DesktopPlatform | undefined;
}

export interface SearchPaletteSurface {
  /** Opens on `scope`; an open palette switches to it instead of closing. */
  open: (scope?: SearchScope) => void;
  /** ⌘K: opens everywhere, or closes the open palette. */
  toggle: () => void;
  node: ReactNode;
}

/** What choosing a palette command does — the sidebar's own actions. */
export function runPaletteCommand(id: PaletteCommandId, current: SearchPaletteInput): void {
  const { toChatTab } = current;
  switch (id) {
    case "new-chat":
      current.destinations.leave();
      void current.commands.createSession();
      return;
    case "new-incognito-chat":
      current.destinations.leave();
      void current.commands.createSession({ incognito: true });
      return;
    case "new-project":
      toChatTab();
      current.setShell((prev) => shellNewProjectSet(prev, true));
      return;
    case "library":
      toChatTab();
      current.destinations.openLibrary();
      return;
    case "agents":
      // A page of the Chat and the Code tab; only the Design tab switches.
      if (current.shell.surface !== "code") toChatTab();
      current.destinations.openAgents();
      return;
    case "skills":
    case "connectors":
      if (current.shell.surface !== "code") toChatTab();
      if (id === "skills") current.destinations.openSkills();
      else current.destinations.openConnectors();
      return;
    case "archive":
      current.openArchive();
      return;
    case "settings":
      current.presentSettings();
      return;
    case "project-settings":
      current.presentCustomize();
      return;
    case "onboarding":
      requestOnboarding();
      return;
  }
}

/** The routing context both the palette and the Archive page open chats with. */
export function openChatContext(input: {
  chatStore: ChatStore;
  view: ShellChatView;
  shell: Pick<AppShellState, "surface" | "designTab">;
  activeProjectId: string | null;
  commands: Pick<AppCommands, "projects" | "selectSession">;
  openChatProject: (root: string, name: string) => void;
  destinations: Pick<ChatDestinationCommands, "leave">;
  toChatTab: () => void;
}): OpenChatContext {
  return {
    chatStore: input.chatStore,
    inChatTab: input.shell.surface === "chat" && !input.shell.designTab,
    activeProjectId: input.activeProjectId,
    displayedSessionId: input.view.focusedSessionId,
    projects: input.commands.projects,
    selectSession: input.commands.selectSession,
    openChatProject: input.openChatProject,
    leave: input.destinations.leave,
    toChatTab: input.toChatTab
  };
}

/** Choosing a project or artifact row (chat rows go through `openChatHit`). */
function openOtherHit(context: OpenChatContext, input: SearchPaletteInput, hit: SearchHit): void {
  const plan = paletteOpenPlan(hit, {
    activeProjectId: context.inChatTab ? input.activeProjectId : null,
    displayedSessionId: context.displayedSessionId
  });
  if (plan.kind === "project") {
    const project = input.commands.projects.find((entry) => entry.id === plan.projectId);
    // A chat project opens as its home; a design (and any other project) is shown as it was.
    if (project && !project.design && !project.isSharedChatSpace) {
      context.toChatTab();
      input.destinations.openProjectHome(plan.projectId);
    } else showProject(context, plan.projectId);
  } else if (plan.kind === "artifact") {
    const { entry } = plan;
    if (plan.plan.kind === "canvas") {
      input.destinations.leave();
      input.openCanvas(entry.path);
    } else if (plan.plan.kind === "chat") {
      const { sessionId, projectId } = plan.plan;
      // Pin the Canvas on that chat first: it shows once the chat is focused.
      input.setShell((prev) => shellCanvasOpened(prev, sessionId, entry.path));
      focusChat(context, sessionId, projectId);
    } else {
      void openManagedPath(entry.absolutePath).catch(() => {});
    }
  }
}

interface RowsInput {
  result: SearchResult;
  query: string;
  scope: SearchScope;
  kind: SearchKind;
  automations: readonly AgentView[];
  shell: SearchPaletteInput["shell"];
  settingsCategories: readonly SettingsCategoryId[];
}

/** The palette's rows; incognito is a Chat-tab command. */
function usePaletteRows(input: RowsInput): PaletteRow[] {
  const { result, query, scope, kind, automations, shell, settingsCategories } = input;
  const incognitoOffered = shell.surface === "chat" && !shell.designTab;
  return useMemo(() => {
    const trimmed = query.trim();
    // Commands are the client's own actions and so are automations, settings and "Ask Mokun":
    // they belong to the unfiltered view of live chats.
    const own = trimmed !== "" && kind === "all" && scope !== "archived";
    return paletteRows({
      result,
      commands:
        scope === "all" && kind === "all" ? matchingCommands(trimmed, incognitoOffered) : [],
      automations: own ? matchingAutomations(automations, trimmed) : [],
      settings: own ? matchingSettings(trimmed, settingsCategories) : [],
      askQuery: own ? trimmed : null,
      capped: kind === "all" && scope !== "archived"
    });
  }, [result, query, scope, kind, automations, incognitoOffered, settingsCategories]);
}

/** Choosing an automation, a setting or "Ask Mokun" (the client's own groups). */
export function chooseOwnRow(row: PaletteRow, current: SearchPaletteInput): void {
  if (row.group === "automations") {
    // A page of the Chat and the Code tab; only the Design tab switches.
    if (current.shell.surface !== "code") current.toChatTab();
    current.destinations.openAgentEditor(row.agent.name);
  } else if (row.group === "settings") {
    current.presentSettings(row.setting.category);
  } else if (row.group === "ask") {
    current.destinations.leave();
    void current.commands
      .startChat({ text: row.query, staged: [], returnToDraft: true })
      .catch((error: unknown) => showToast(unknownErrorMessage(error), { isError: true }));
  }
}

/** Mod+Return on an automation: the Automations page's Run now, and its chat opens. */
function runAutomationRow(agent: AgentView, current: SearchPaletteInput): void {
  if (current.shell.surface !== "code") current.toChatTab();
  void current
    .runAutomation(agent)
    .then((failure) => failure && showToast(failure, { isError: true }));
}

export function useSearchPalette(input: SearchPaletteInput): SearchPaletteSurface {
  const { chatStore, view } = input;
  const [isOpen, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [kind, setKind] = useState<SearchKind>("all");
  const [undo, setUndo] = useState<ArchiveUndo | null>(null);
  const openRef = useRef(false);
  openRef.current = isOpen;
  const latest = useRef(input);
  latest.current = input;
  const ready = view.connection === "ready";
  const hasWorkspace = input.workspaceLabel !== null;
  const [inventory, setInventory] = useState<SearchInventory | null>(null);
  const offers = useMemo(
    () => paletteOffers(availableScopes(hasWorkspace), inventory, scope, kind),
    [hasWorkspace, inventory, scope, kind]
  );
  const { scopes, kinds, shownScope, shownKind } = offers;
  const search = usePaletteSearch(chatStore, isOpen && ready, {
    query,
    scope: shownScope,
    kind: shownKind
  });
  const { refresh, reset, stop } = search;
  useEffect(() => setInventory(search.inventory), [search.inventory]);
  const automations = usePaletteAutomations(
    chatStore,
    isOpen && ready,
    input.shell.surface !== "code"
  );

  const open = useCallback(
    (next: SearchScope = "all") => {
      setScope(next);
      if (openRef.current) return;
      reset();
      setQuery("");
      setKind("all");
      setUndo(null);
      setOpen(true);
    },
    [reset]
  );
  const close = useCallback(() => {
    stop();
    setOpen(false);
  }, [stop]);

  const rows = usePaletteRows({
    result: search.result,
    query,
    scope: shownScope,
    kind: shownKind,
    automations,
    shell: input.shell,
    settingsCategories: input.settingsCategories
  });

  const choose = useCallback(
    (row: PaletteRow): void => {
      // "Show all N chats" stays in the palette and picks that tab.
      if (row.group === "more") {
        setKind(GROUP_KIND[row.target]);
        return;
      }
      close();
      const current = latest.current;
      if (row.group === "commands") {
        runPaletteCommand(row.command.id, current);
      } else if (row.group === "chats" || row.group === "projects" || row.group === "artifacts") {
        const context = openChatContext({ ...current, chatStore });
        if (row.hit.kind === "chat") openChatHit(context, row.hit);
        else openOtherHit(context, current, row.hit);
      } else {
        chooseOwnRow(row, current);
      }
    },
    [chatStore, close]
  );
  const run = useCallback(
    (agent: AgentView): void => {
      close();
      runAutomationRow(agent, latest.current);
    },
    [close]
  );

  // Archive / Restore change the listing the runtime snapshotted: ask again.
  const setArchived = useCallback(
    (id: string, archived: boolean, then: () => void): void => {
      void latest.current.commands.setSessionArchived(id, archived).then((ok) => {
        if (!ok) return;
        then();
        refresh();
      });
    },
    [refresh]
  );
  const restore = useCallback(
    (hit: SearchHit): void => setArchived(hit.sessionId ?? hit.id, false, () => {}),
    [setArchived]
  );
  const archive = useCallback(
    (hit: SearchHit): void => {
      const id = hit.sessionId ?? hit.id;
      setArchived(id, true, () => setUndo({ id, title: hit.title }));
    },
    [setArchived]
  );
  const undoArchive = useCallback((): void => {
    if (!undo) return;
    setArchived(undo.id, false, () => setUndo(null));
  }, [undo, setArchived]);
  const expireUndo = useCallback(() => setUndo(null), []);

  const node = isOpen ? (
    <SearchPalette
      mode={input.theme}
      query={query}
      onQueryChange={setQuery}
      rows={rows}
      searching={search.searching}
      error={ready ? search.error : uiText("nav.search.notConnected")}
      scopes={scopes}
      kinds={kinds}
      scope={shownScope}
      workspaceLabel={input.workspaceLabel}
      onScopeChange={setScope}
      kind={shownKind}
      onKindChange={setKind}
      counts={tabCounts(search.totals, query, shownScope)}
      onChoose={choose}
      onRestore={restore}
      onArchive={archive}
      onRun={run}
      onRetry={refresh}
      undo={undo}
      onUndo={undoArchive}
      onUndoExpire={expireUndo}
      platform={input.platform ?? "macos"}
      onClose={close}
    />
  ) : null;
  const toggle = useCallback(() => (isOpen ? close() : open()), [isOpen, close, open]);
  return { open, toggle, node };
}
