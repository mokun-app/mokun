/**
 * A code workspace's home in the main area (Swift `CodeProjectHomePage`): the chat project home's
 * frame with Chats, Changes, Knowledge and Settings over the runtime in front. A workspace without
 * an attached runtime says so and offers "Start" instead of empty lists or a write to another
 * workspace's runtime; its chats and the composer work either way (the composer starts the runtime).
 */

import { useMemo, useState, type JSX, type ReactNode } from "react";
import { CodeChangesTab, CodeChatsTab, CodeSectionTab, menuEntries } from "./CodeHomeTabs.js";
import type { ChatStore, ChatStoreView, ShellChatView } from "../application/chat-store.js";
import type { SessionSummary } from "../application/session-store.js";
import type { ProjectChatRows } from "./use-project-chat-rows.js";
import {
  CODE_HOME_TABS,
  projectHomeTabLabel,
  sectionOf,
  type ProjectHomeSection,
  type ProjectHomeSections,
  type ProjectHomeTab
} from "../application/project-home.js";
import { sessionRowStatus } from "../application/session-activity.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import { DEFAULT_PROJECT_ICON_ID, nameColorId } from "../domain/project-appearance.js";
import { formatLocale } from "../domain/ui-locale.js";
import { isSamePath, workspacePathKey } from "../domain/workspace-path.js";
import { uiText } from "../i18n/ui-text.js";
import type { StartComposerPort } from "../features/chat/StartComposer.js";
import { CodeStartNotice } from "../features/project-home/CodeHomeParts.js";
import { ProjectHomePage } from "../features/project-home/ProjectHomePage.js";
import {
  abbreviateHome,
  instructionGlanceText,
  projectGlance
} from "../features/project-home/project-home-model.js";
import { useChatSelector } from "../application/chat-store-hooks.js";
import { readGitStrip } from "../domain/git-strip.js";
import { useCodeFolderRanking } from "../features/sessions/use-code-folder-ranking.js";
import type { ProjectGlance } from "../features/project-home/project-home-model.js";
import type { CodeFolder } from "../features/sessions/code-project-tree.js";
import { Chip } from "../ui/primitives/Chip.js";
import { ContextMenu } from "../ui/primitives/Menu.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../ui/theme/tokens.js";
import { openProjectFile } from "../infrastructure/tauri/desktop-bridge.js";
import type { AppCommands } from "./use-app-commands.js";
import type { ChatDestinationCommands } from "./use-chat-destination.js";
import { codeSectionNeedsRuntime, type CodeSectionEnv } from "./code-home-sections.js";
import type { CustomizeSurface } from "./use-customize-surface.js";
import type { CodeHomeSupport } from "./use-code-tree-config.js";
import { useProjectChatRows } from "./use-project-chat-rows.js";
import { useProjectHomeFacts, type ProjectHomeFacts } from "./use-project-home-facts.js";
import { usePortPanes } from "./use-project-panes.js";
import { useInstructionFile, type InstructionFile } from "./use-instruction-file.js";
import { useKeptWorktrees } from "./use-kept-worktrees.js";
import type { KeptWorktreesView } from "../features/project-home/KeptWorktrees.js";
import { trimTrailing } from "../domain/char-trim.js";
import type { WorkspaceChanges } from "../application/inspector-store.js";

export interface CodeHomeHostInput {
  theme: ThemeMode;
  /** The workspace's folder: the page's name. */
  root: string;
  tab: ProjectHomeTab;
  sectionMemory: ProjectHomeSections;
  chatStore: ChatStore;
  view: ShellChatView;
  commands: AppCommands;
  /** The uncommitted files of the runtime in front. */
  uncommitted: WorkspaceChanges;
  support: CodeHomeSupport;
  /** The folder the window's runtime serves. */
  workspaceRoot: string;
  customize: CustomizeSurface;
  /** The sections in which the workspace decides something itself. */
  ownSections: ReadonlySet<ProjectHomeSection>;
  startComposer: StartComposerPort;
  destinations: ChatDestinationCommands;
  platform: DesktopPlatform;
  revealLabel: string;
  homeDir: string;
  /** Opens a file of the attached workspace in the editor. */
  openEditorFile: (relativePath: string) => void;
  /** "Open in Design" of the folder in front, when this build offers it. */
  onOpenInDesign?: (() => void) | undefined;
}

/** The folder the page names when the tree does not list it (a home opened by path). */
function folderNamed(root: string, listed: CodeFolder | undefined): CodeFolder {
  if (listed) return listed;
  const parts = root.split(/[\\/]/).filter(Boolean);
  return { root, name: parts[parts.length - 1] ?? root };
}

type RuntimeState = "asleep" | "working" | "ready";

/** In front it is asleep once it was put to sleep, elsewhere while no runtime is parked for it. */
function homeState(
  view: ShellChatView,
  attached: boolean,
  pooled: boolean,
  working: boolean
): RuntimeState {
  if (attached ? view.asleep === true : !pooled) return "asleep";
  return working ? "working" : "ready";
}

const STATE_TONE = { asleep: "neutral", working: "accent", ready: "success" } as const;
const STATE_TEXT = {
  asleep: "chatTree.code.asleep",
  working: "chatTree.code.working",
  ready: "projectHome.code.ready"
} as const;

/** The overview a code home's Chats tab states: what the runtime in front knows, and the instruction file. */
function codeGlance(
  input: {
    homeDir: string;
    instruction: Pick<InstructionFile, "name" | "text">;
    facts: Pick<ProjectHomeFacts, "memoryCount" | "indexStatus">;
  },
  connected: boolean
): ProjectGlance {
  const status = connected ? input.facts.indexStatus : null;
  const { name, text } = input.instruction;
  return {
    ...projectGlance({
      project: { readOnlyPathCount: 0 },
      instructions: "",
      memoryCount: connected ? input.facts.memoryCount : null,
      indexStatus: null,
      libraryEntries: [],
      homeDir: input.homeDir
    }),
    // The file's start when it could be read; its name while the runtime cannot say.
    instructionPreview: text === null ? (name ?? null) : instructionGlanceText(text),
    indexFileCount: status?.enabled === true ? status.fileCount : null,
    indexOff: status !== null && !status.enabled,
    linkedFolderCount: status
      ? status.sources.filter((entry) => entry.kind === "read-only").length
      : 0,
    showsRecentFiles: false,
    gap: null
  };
}

function PathLine(props: {
  mode: ThemeMode;
  root: string;
  homeDir: string;
  branch: string | null;
}): JSX.Element {
  const path = abbreviateHome(props.root, props.homeDir);
  return (
    <span
      title={props.root}
      style={{
        ...sizeStyle("body"),
        color: paletteFor(props.mode).inkSecondary,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis"
      }}
    >
      {props.branch ? `${path} · ${props.branch}` : path}
    </span>
  );
}

interface HomeContentInput {
  input: CodeHomeHostInput;
  folder: CodeFolder;
  chats: SessionSummary[];
  glance: ProjectGlance;
  rows: ProjectChatRows;
  instruction: InstructionFile;
  connected: boolean;
  section: ProjectHomeSection | undefined;
  notice: ReactNode;
  sectionEnv: CodeSectionEnv;
  openSection: (section: ProjectHomeSection) => void;
  openFile: (path: string) => void;
  keptCopies: KeptWorktreesView;
}

/** The tab in front: the chats, the changes of the attached runtime, or a Knowledge / Settings section. */
function codeHomeContent(c: HomeContentInput): ReactNode {
  const { input, instruction } = c;
  if (input.tab === "chats") {
    return (
      <CodeChatsTab
        input={input}
        folder={c.folder}
        chats={c.chats}
        glance={c.glance}
        rows={c.rows}
        connected={c.connected}
        keptCopies={c.keptCopies}
        onEditInstructions={() =>
          (instruction.name
            ? instruction.open
            : (instruction.create ?? (() => c.openSection("instructions"))))()
        }
      />
    );
  }
  if (input.tab === "changes") {
    return c.connected ? (
      <CodeChangesTab mode={input.theme} changes={input.uncommitted} onOpenFile={c.openFile} />
    ) : (
      c.notice
    );
  }
  return (
    <CodeSectionTab
      mode={input.theme}
      tab={input.tab}
      section={c.section}
      env={c.sectionEnv}
      ownSections={c.connected ? input.ownSections : NO_SECTIONS}
      notice={!c.connected && codeSectionNeedsRuntime(c.section) ? c.notice : null}
      onSelect={c.openSection}
    />
  );
}

const NO_SECTIONS: ReadonlySet<ProjectHomeSection> = new Set();

/** Null while the open chat works in a worktree: the strip names that worktree's branch then. */
function projectBranch(view: ChatStoreView): string | null {
  const { workingCopyRoot, scalars } = view.stream;
  return workingCopyRoot === null ? (readGitStrip(scalars.gitStrip)?.branch ?? null) : null;
}

export function CodeHomeHost(input: CodeHomeHostInput): JSX.Element {
  const { theme: mode, root, tab, support, commands, destinations } = input;
  const key = workspacePathKey(root);
  const folder = folderNamed(root, support.folderOf(root));
  const attached = input.workspaceRoot.length > 0 && isSamePath(root, input.workspaceRoot);
  const connected = attached && input.view.connection === "ready";
  const pooled = support.runtimes.pooled.has(key);
  const section = sectionOf(input.sectionMemory, key, tab);

  const chats = useMemo(() => support.chatsOf(root), [support, root]);
  const rows = useProjectChatRows({
    mode,
    commands,
    chatTree: undefined,
    sessions: chats,
    activity: support.activity
  });
  const panes = usePortPanes(input.chatStore);
  const facts = useProjectHomeFacts(panes, `${key}:${tab}`, connected);
  // The project's own files: its instruction file and the ones the section lists.
  const openPath = (path: string): void => void openProjectFile(path).catch(() => {});
  const absolute = (path: string): string => `${trimTrailing(root, "\\/")}/${path}`;
  const instruction = useInstructionFile({
    chatStore: input.chatStore,
    connected,
    root,
    recorded: support.instructionFile(root),
    openEditorFile: input.openEditorFile,
    openExternal: (name) => openPath(absolute(name))
  });
  const keptCopies = useKeptWorktrees({
    chatStore: input.chatStore,
    connected,
    root,
    otherRoots: support.folderRoots()
  });
  const glance = codeGlance({ homeDir: input.homeDir, instruction, facts }, connected);
  const { ranking, setPinned } = useCodeFolderRanking();
  const pinned = ranking.pinned.has(key);
  const strip = useChatSelector(input.chatStore, projectBranch);
  const branch = connected ? strip : null;
  const working = attached
    ? chats.some((chat) => sessionRowStatus(support.activity[chat.id]) === "running")
    : support.runtimes.busy.has(key);
  const state = homeState(input.view, attached, pooled, working);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const openSection = (target: ProjectHomeSection): void => destinations.selectHomeSection(target);
  const notice = (
    <CodeStartNotice
      mode={mode}
      name={folder.name}
      opening={!attached && pooled}
      onStart={() => support.onStart(folder)}
    />
  );
  const sectionEnv: CodeSectionEnv = {
    mode,
    name: folder.name,
    instructionFile: instruction.name,
    instructionExcerpt: instruction.excerpt,
    revealLabel: input.revealLabel,
    customize: input.customize,
    facts,
    memoryActions: panes.actions.memoryActions,
    onOpenInstructionFile: instruction.open,
    onCreateInstructionFile: instruction.create,
    onReveal: () => support.onReveal(folder),
    onCopyPath: () => support.onCopyPath(folder),
    onSection: openSection
  };
  const content = codeHomeContent({
    input,
    folder,
    chats,
    glance,
    rows,
    instruction,
    connected,
    section,
    notice,
    sectionEnv,
    openSection,
    openFile: (path) => openPath(absolute(path)),
    keptCopies
  });

  const holdsTerminal = support.terminalRoots().some((entry) => isSamePath(entry, root));
  const verdict =
    state !== "ready" ? state : holdsTerminal ? ("terminalRunning" as const) : ("allowed" as const);
  return (
    <>
      <ProjectHomePage
        mode={mode}
        project={{
          name: folder.name,
          icon: DEFAULT_PROJECT_ICON_ID,
          color: nameColorId(folder.name)
        }}
        tabs={CODE_HOME_TABS}
        subtitle={<PathLine mode={mode} root={root} homeDir={input.homeDir} branch={branch} />}
        chip={
          <Chip mode={mode} size="compact" tone={STATE_TONE[state]}>
            {uiText(STATE_TEXT[state])}
          </Chip>
        }
        tab={tab}
        tabLabel={(entry) =>
          projectHomeTabLabel(
            entry,
            uiText(`projectHome.tab.${entry}`),
            { chats: chats.length, files: 0 },
            (count) => count.toLocaleString(formatLocale)
          )
        }
        onTab={destinations.selectHomeTab}
        onNewChat={() => support.onNewChatIn(folder)}
        onActions={setMenu}
        fillsHeight={tab === "knowledge" || tab === "settings"}
      >
        {content}
      </ProjectHomePage>
      {menu ? (
        <ContextMenu
          mode={mode}
          label={uiText("chatTree.projectActions")}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={menuEntries({
            platform: input.platform,
            folder,
            support,
            verdict,
            pinned,
            onTogglePin: () => setPinned(key, !pinned),
            onOpenInDesign: attached ? input.onOpenInDesign : undefined
          })}
        />
      ) : null}
      {rows.layer}
    </>
  );
}
