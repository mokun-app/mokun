/**
 * The Design tab in the shell. A
 * client view over the CHAT runtime: the runtime never learns a third mode —
 * `runtimeSurfaceOf` maps the tab to "chat" before every connect, so a code
 * runtime is never spawned for it (the CLI reads any non-"chat" value as code).
 */

import type { MokunSurfaceMode } from "@mokun/runtime/ipc/browser";
import type { AppShellState, ShellInspectorMode } from "./app-shell-store.js";
import type { SidebarMode } from "./derived/shell-layout.js";

/** What the window switcher shows: the two runtime surfaces plus the Design tab. */
export type ClientSurface = MokunSurfaceMode | "design";

export const CLIENT_SURFACES: readonly ClientSurface[] = ["code", "chat", "design"];

export function runtimeSurfaceOf(surface: ClientSurface): MokunSurfaceMode {
  return surface === "code" ? "code" : "chat";
}

export function clientSurfaceOf(
  state: Pick<AppShellState, "surface" | "designTab">
): ClientSurface {
  return state.surface === "chat" && state.designTab ? "design" : state.surface;
}

/** A chat project as the shell needs it: its folder, and whether it is a design. */
export interface ShellProjectFact {
  workspaceRoot?: string | undefined;
  design?: unknown;
  isSharedChatSpace?: boolean | undefined;
}

/** What the surface switch reads to remember the Chat tab's project (session facts, not state). */
export interface ChatProjectFacts {
  /** Root the connected runtime serves (`view.stream.workspaceRoot`). */
  liveRoot: string | null | undefined;
  /** The window's workspace (a chat project opened from the sidebar or the Projects pane). */
  appRoot: string;
  projects: ReadonlyArray<ShellProjectFact>;
}

/** The non-design chat project whose folder serves `root` (a chat folder inside it counts). */
export function chatProjectRootOf(
  projects: ReadonlyArray<ShellProjectFact>,
  root: string | null | undefined
): string | null {
  const match = projects.find(
    (project) => !project.design && project.workspaceRoot && servesRoot(root, project.workspaceRoot)
  );
  return match?.workspaceRoot ?? null;
}

/**
 * Switch tabs. Chat ↔ Design keep one runtime. Each tab keeps its own project:
 * leaving Chat remembers the chat project it served, so Design → Chat comes
 * back to it instead of the design folder the runtime moved to. The design preview belongs to the Design tab
 * (`shellDesignPreviewOpen`): it is there with the open project and gone on the
 * way out; a browser the other tabs had open never crosses into or out of it.
 */
export function shellClientSurfaceSelected(
  state: AppShellState,
  surface: ClientSurface,
  facts?: ChatProjectFacts
): AppShellState {
  const from = clientSurfaceOf(state);
  if (from === surface) return state;
  const runtime = runtimeSurfaceOf(surface);
  let chatProjectRoot = state.chatProjectRoot;
  if (facts && from === "chat") {
    chatProjectRoot = chatProjectRootOf(facts.projects, facts.liveRoot) ?? chatProjectRoot;
  }
  if (facts && from === "design" && surface === "chat" && chatProjectRoot === null) {
    // Launched straight into Design: the window's chat project, else the shared chat space.
    chatProjectRoot =
      chatProjectRootOf(facts.projects, facts.appRoot) ??
      facts.projects.find((project) => project.isSharedChatSpace)?.workspaceRoot ??
      null;
  }
  const crossesDesign = surface === "design" || from === "design";
  return {
    ...state,
    surface: runtime,
    designTab: surface === "design",
    chatProjectRoot,
    // Projects / Library pages belong to the Chat tab; every switch returns to the chat.
    chatDestination: null,
    ...(crossesDesign ? { browserOpen: false, browserExpanded: false } : {}),
    ...(surface === "design" && state.designProjectId
      ? { companionFocus: "companion" as const }
      : {})
  };
}

/** The user picked a chat project for the Chat tab (sidebar, Projects pane). */
export function shellChatProjectSelected(
  state: AppShellState,
  root: string,
  projects: ReadonlyArray<ShellProjectFact>
): AppShellState {
  const chatProjectRoot = chatProjectRootOf(projects, root);
  if (!chatProjectRoot || state.chatProjectRoot === chatProjectRoot) return state;
  return { ...state, chatProjectRoot };
}

/**
 * A chat project opened from the Design tab (a finished hand-off's "Open
 * project"): the Chat tab comes forward on that project's folder.
 */
export function shellChatProjectOpened(
  state: AppShellState,
  root: string | undefined,
  projects: ReadonlyArray<ShellProjectFact>
): AppShellState {
  const chat = shellClientSurfaceSelected(state, "chat");
  return root ? shellChatProjectSelected(chat, root, projects) : chat;
}

/**
 * Sidebar and inspector policy of the tab on screen. Design starts with the
 * design tree open (the only way between designs) and the inspector hidden —
 * the canvas is the content — and keeps its own toggles, so hiding them there
 * never hides them in Chat or Code. The resolver sees only these
 * inputs; it has no Design branch.
 */
export function shellPanelModes(
  state: Pick<AppShellState, "designTab" | "designPanels" | "sidebarMode" | "inspectorMode">
): { sidebarMode: SidebarMode; inspectorMode: ShellInspectorMode } {
  return state.designTab
    ? state.designPanels
    : { sidebarMode: state.sidebarMode, inspectorMode: state.inspectorMode };
}

export const DESIGN_PANEL_DEFAULTS: AppShellState["designPanels"] = {
  sidebarMode: "auto",
  inspectorMode: "hidden"
};

/**
 * The Design tab shows its open project's preview as the floor of the
 * companion slot (Swift `DesignTabStore.isPreviewOpen`): derived from the tab
 * and the project, never stored, so nothing can close it but closing the
 * project or leaving the tab. Opening a project shows it beside the chat — the
 * one deliberate exception to S4 (no auto-opened panes), documented in
 * docs/GUI-Design-Rules.md.
 */
export function shellDesignPreviewOpen(
  state: Pick<AppShellState, "designTab" | "designProjectId">
): boolean {
  return state.designTab && state.designProjectId !== null;
}

/** Open (or, with null, close) a design project; its preview comes and goes with it. */
export function shellDesignProjectOpened(
  state: AppShellState,
  projectId: string | null
): AppShellState {
  if (state.designProjectId === projectId) return state;
  return {
    ...state,
    designProjectId: projectId,
    ...(projectId ? { companionFocus: "companion" as const } : { browserExpanded: false })
  };
}

/** "Open in Design" opened a design: the Design tab comes forward on it. */
export function shellOpenedInDesign(state: AppShellState, projectId: string): AppShellState {
  return shellDesignProjectOpened(shellClientSurfaceSelected(state, "design"), projectId);
}

/**
 * The chat runtime root a connect asks for: an open design project's folder
 * in the Design tab, the Chat tab's own project in Chat, otherwise null ("":
 * the runtime keeps or resolves its chat workspace). The Chat tab's root is
 * never a design project's folder.
 */
export function chatConnectRoot(
  state: Pick<AppShellState, "designTab" | "designProjectId" | "chatProjectRoot">,
  projects: ReadonlyArray<ShellProjectFact & { id: string }>
): string | null {
  if (state.designTab) {
    if (!state.designProjectId) return null;
    return projects.find((project) => project.id === state.designProjectId)?.workspaceRoot ?? null;
  }
  return state.chatProjectRoot
    ? (projects.find(
        (project) => !project.design && project.workspaceRoot === state.chatProjectRoot
      )?.workspaceRoot ?? null)
    : null;
}

/**
 * The chat project the chat runtime should serve (`openChatProject`): the
 * folder `chatConnectRoot` picks, as a project. Null keeps what it serves.
 */
export function chatProjectToServe(
  state: Pick<AppShellState, "designTab" | "designProjectId" | "chatProjectRoot">,
  projects: ReadonlyArray<ShellProjectFact & { id: string }>
): { id: string; root: string } | null {
  const root = chatConnectRoot(state, projects);
  if (!root) return null;
  const project = projects.find((candidate) => candidate.workspaceRoot === root);
  return project ? { id: project.id, root } : null;
}

/**
 * The connected runtime serves the project: its root is the project folder or
 * a chat folder inside it (Swift `DesignShellWiring.servesProject`). False
 * while a project switch is still in flight.
 */
export function servesRoot(
  served: string | null | undefined,
  projectRoot: string | undefined
): boolean {
  if (!served || !projectRoot) return false;
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const a = norm(served);
  const b = norm(projectRoot);
  return a === b || a.startsWith(`${b}/`);
}

/**
 * Which dragged width a companion uses: the browser showing a design project
 * keeps its own (`designPreview`, Swift `designPreviewWidth`), so dragging the
 * chat's browser never resizes the Design preview and back.
 */
export function companionWidthColumn<C extends "canvas" | "editor" | "browser">(
  state: Pick<AppShellState, "designTab" | "designProjectId">,
  companion: C
): C | "designPreview" {
  return shellDesignPreviewOpen(state) && companion === "browser" ? "designPreview" : companion;
}

/**
 * An open design project's preview asks for the widest companion; the shell
 * resolver clamps it so the chat keeps `companionChatMinWidth` (S3). A width
 * the user dragged wins. Null everywhere else.
 */
export function designPreviewWidth(
  state: Pick<AppShellState, "designTab" | "designProjectId">,
  companion: string
): number | null {
  return shellDesignPreviewOpen(state) && companion === "browser" ? Number.MAX_SAFE_INTEGER : null;
}

/**
 * Continue in Code: the Code tab comes forward with the
 * hand-off prompt waiting in its composer — no clipboard. The runtime wrote
 * the prompt (`prepareDesignHandoff`); the user sends it.
 */
export function shellHandoffToCode(state: AppShellState, prompt: string): AppShellState {
  return {
    ...shellClientSurfaceSelected(state, "code"),
    composerSeed: { text: prompt, nonce: (state.composerSeed?.nonce ?? 0) + 1 }
  };
}
