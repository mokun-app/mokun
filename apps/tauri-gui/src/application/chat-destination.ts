/**
 * Destinations: the Library, Agents, Skills, Connectors and Archive pages and a chat project's home
 * that take the chat pane's place (sidebar rows below "New chat", like Claude /
 * ChatGPT; the Archive page sits behind the list's last row, a home behind its
 * project's name in the tree). Not a dialog — Settings may still open over a
 * page. `null` is the chat. Selecting or creating a chat, switching the chat
 * project and any Code / Design switch return to the chat (Swift twin: the Mac
 * sidebar). Library and project homes belong to the Chat tab; Agents, Skills,
 * Connectors and Archive show in the Code tab too. Pure transitions over
 * `AppShellState.chatDestination`.
 */

import type { AgentPrefill } from "../domain/agent-editor.js";
import { isSamePath, workspacePathKey } from "../domain/workspace-path.js";
import type { AppShellState } from "./app-shell-store.js";
import {
  sectionSelected,
  tabOfSection,
  type ProjectHomeSection,
  type ProjectHomeTab
} from "./project-home.js";

export type ChatDestinationPage =
  "projectHome" | "library" | "agents" | "skills" | "connectors" | "archive";

/** What opens the Agents page straight into the editor: a new agent filled from a chat, or an existing one. */
export type AgentsRequest = { key: number } & (
  { kind: "new"; prefill: AgentPrefill } | { kind: "edit"; name: string; showCheck?: boolean }
);

export type ChatDestination =
  | { page: "projectHome"; projectId: string; tab: ProjectHomeTab }
  /** A code workspace's home, named by its folder (the Code tab's twin of a project's home). */
  | { page: "codeHome"; root: string; tab: ProjectHomeTab }
  | { page: "library" }
  | { page: "archive" }
  | { page: "agents"; request?: AgentsRequest }
  /** The app's own skills and connectors (every chat), not one project's. */
  | { page: "skills" }
  | { page: "connectors" };

/** The destination after the user asks for `page` (same reference when nothing changes). */
export function chatDestinationOpened(
  current: ChatDestination | null,
  page: Exclude<ChatDestinationPage, "projectHome">
): ChatDestination {
  return current?.page === page ? current : ({ page } as ChatDestination);
}

export function shellChatDestinationOpened(
  state: AppShellState,
  page: Exclude<ChatDestinationPage, "projectHome">
): AppShellState {
  const chatDestination = chatDestinationOpened(state.chatDestination, page);
  return chatDestination === state.chatDestination ? state : { ...state, chatDestination };
}

/**
 * A chat project's home, on `tab` (or the tab of `section`, which is remembered for the project).
 * Opening it changes no chat: the home reads its project by name.
 */
export function shellProjectHomeOpened(
  state: AppShellState,
  projectId: string,
  target: { tab?: ProjectHomeTab; section?: ProjectHomeSection } = {}
): AppShellState {
  const tab = target.section ? tabOfSection(target.section) : (target.tab ?? "chats");
  const sections = target.section
    ? sectionSelected(state.projectHomeSections, projectId, target.section)
    : state.projectHomeSections;
  const current = state.chatDestination;
  const same =
    current?.page === "projectHome" && current.projectId === projectId && current.tab === tab;
  if (same && sections === state.projectHomeSections) return state;
  return {
    ...state,
    projectHomeSections: sections,
    chatDestination: same ? current : { page: "projectHome", projectId, tab }
  };
}

/**
 * A code workspace's home on `tab` (or the tab of `section`). The folder's key names its sections
 * in the memory the chat homes share; opening it changes no chat.
 */
export function shellCodeHomeOpened(
  state: AppShellState,
  root: string,
  target: { tab?: ProjectHomeTab; section?: ProjectHomeSection } = {}
): AppShellState {
  const key = workspacePathKey(root);
  const tab = target.section ? tabOfSection(target.section) : (target.tab ?? "chats");
  const sections = target.section
    ? sectionSelected(state.projectHomeSections, key, target.section)
    : state.projectHomeSections;
  const current = state.chatDestination;
  const same =
    current?.page === "codeHome" && isSamePath(current.root, root) && current.tab === tab;
  if (same && sections === state.projectHomeSections) return state;
  return {
    ...state,
    projectHomeSections: sections,
    chatDestination: same ? current : { page: "codeHome", root, tab }
  };
}

/** Another tab of the open home. */
export function shellProjectHomeTabSelected(
  state: AppShellState,
  tab: ProjectHomeTab
): AppShellState {
  const current = state.chatDestination;
  return (current?.page === "projectHome" || current?.page === "codeHome") && current.tab !== tab
    ? { ...state, chatDestination: { ...current, tab } }
    : state;
}

/** Another section of the open home's Knowledge or Settings tab. */
export function shellProjectHomeSectionSelected(
  state: AppShellState,
  section: ProjectHomeSection
): AppShellState {
  const current = state.chatDestination;
  if (current?.page === "codeHome") return shellCodeHomeOpened(state, current.root, { section });
  return current?.page === "projectHome"
    ? shellProjectHomeOpened(state, current.projectId, { section })
    : state;
}

/** The Agents page, open on the editor `request` describes. */
export function shellAgentsRequested(
  state: AppShellState,
  request: DistributiveOmit<AgentsRequest, "key">
): AppShellState {
  const previous =
    state.chatDestination?.page === "agents" ? (state.chatDestination.request?.key ?? 0) : 0;
  return {
    ...state,
    chatDestination: { page: "agents", request: { ...request, key: previous + 1 } }
  };
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Back to the chat (a chat picked or created, the project switched). */
export function shellChatDestinationLeft(state: AppShellState): AppShellState {
  return state.chatDestination === null ? state : { ...state, chatDestination: null };
}

const CODE_PAGES: ReadonlySet<ChatDestination["page"]> = new Set([
  "agents",
  "skills",
  "connectors",
  "archive",
  "codeHome"
]);

/** The page on screen: the Chat tab has all of them, the Code tab all but Library and a project's home, Design none. */
export function shellChatDestination(
  state: Pick<AppShellState, "surface" | "designTab" | "chatDestination">
): ChatDestination | null {
  if (state.designTab) return null;
  if (state.surface === "chat") {
    return state.chatDestination?.page === "codeHome" ? null : state.chatDestination;
  }
  const page = state.chatDestination?.page;
  return state.surface === "code" && page !== undefined && CODE_PAGES.has(page)
    ? state.chatDestination
    : null;
}

/** The inspector column belongs beside a chat: not on a destination page, not on Code's start page (no chat open), not in Design. */
export function shellSupportsInspector(
  state: Pick<AppShellState, "surface" | "designTab" | "chatDestination">,
  chatOpen: boolean
): boolean {
  return (
    !state.designTab &&
    shellChatDestination(state) === null &&
    (state.surface !== "code" || chatOpen)
  );
}
