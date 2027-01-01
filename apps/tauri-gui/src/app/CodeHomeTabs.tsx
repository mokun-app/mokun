/** The tabs and the menu of a code workspace's home (`CodeHomeHost`): each reads the runtime in front or says why not. */

import { useChatSelector } from "../application/chat-store-hooks.js";
import type { ChatStoreView } from "../application/chat-store.js";
import { readGitStrip, type GitStripView } from "../domain/git-strip.js";
import { useState, type JSX, type ReactNode } from "react";
import type { WorkspaceChanges } from "../application/inspector-store.js";
import type { ProjectHomeSection, ProjectHomeTab } from "../application/project-home.js";
import type { SessionSummary } from "../application/session-store.js";
import { platformCopy, type DesktopPlatform } from "../domain/capabilities.js";
import { workspacePathKey } from "../domain/workspace-path.js";
import { uiText } from "../i18n/ui-text.js";
import { showToast } from "../application/toast-store.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import {
  KeptWorktreesBlock,
  type KeptWorktreesView
} from "../features/project-home/KeptWorktrees.js";
import { openManagedPath } from "../infrastructure/tauri/desktop-bridge.js";
import {
  UncommittedFilesHeader,
  WorkspaceChangesContent,
  useFollowChanges
} from "../features/inspector/WorkspaceChangesStates.js";
import { ChangedFileList } from "../features/chat/ChangedFileCard.js";
import { UncommittedFileCards } from "../features/chat/UncommittedFileCards.js";
import { toggleExpandedPath } from "../features/chat/files-review-expansion.js";
import { HomeCard } from "../features/project-home/ProjectHomeParts.js";
import { ProjectHomeChatsTab } from "../features/project-home/ProjectHomeChatsTab.js";
import { ProjectHomeSectionPage } from "../features/project-home/ProjectHomeSectionPage.js";
import type { ProjectGlance } from "../features/project-home/project-home-model.js";
import type { CodeFolder } from "../features/sessions/code-project-tree.js";
import { uiAction } from "../ui/actions/ui-actions.js";
import type { MenuEntry } from "../ui/primitives/Menu.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { CodeHomeHostInput } from "./CodeHomeHost.js";
import { sectionEntries } from "./ProjectHomeHost.js";
import {
  codeKnowledgeSection,
  codeSettingsSection,
  type CodeSectionEnv
} from "./code-home-sections.js";
import type { CodeHomeSupport } from "./use-code-tree-config.js";
import type { ProjectChatRows } from "./use-project-chat-rows.js";

/** The Changes tab of the runtime in front: the uncommitted files, each unfolding in place. */
export function CodeChangesTab(props: {
  mode: ThemeMode;
  changes: WorkspaceChanges;
  onOpenFile: (path: string) => void;
}): JSX.Element {
  const { mode, changes } = props;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  useFollowChanges(changes, "project");
  return (
    <HomeCard mode={mode}>
      <div style={{ minHeight: 320, display: "flex", flexDirection: "column" }}>
        <UncommittedFilesHeader mode={mode} changes={changes} />
        <WorkspaceChangesContent mode={mode} changes={changes}>
          <ChangedFileList focus={null}>
            <UncommittedFileCards
              mode={mode}
              changes={changes}
              isOpen={(path) => open.has(path)}
              onToggle={(path) => setOpen((prev) => toggleExpandedPath(prev, path))}
              onOpenFile={props.onOpenFile}
            />
          </ChangedFileList>
        </WorkspaceChangesContent>
      </div>
    </HomeCard>
  );
}

const SLEEP_HINTS = {
  working: "chatTree.code.working",
  terminalRunning: "chatTree.code.terminalRunning",
  asleep: "chatTree.code.alreadyAsleep"
} as const;

export function menuEntries(input: {
  platform: DesktopPlatform;
  folder: CodeFolder;
  support: CodeHomeSupport;
  verdict: "allowed" | "working" | "terminalRunning" | "asleep";
  pinned: boolean;
  onTogglePin: () => void;
  onOpenInDesign: (() => void) | undefined;
}): MenuEntry[] {
  const { folder, support, verdict } = input;
  const item = (id: string, label: string, icon: string, onSelect: () => void): MenuEntry => ({
    kind: "item",
    id,
    label,
    icon,
    onSelect
  });
  const entries: MenuEntry[] = [
    item(
      "pin",
      uiText(input.pinned ? "chatTree.unpin" : "chatTree.pin"),
      "push-pin",
      input.onTogglePin
    )
  ];
  if (input.onOpenInDesign) {
    const design = uiAction("design.open");
    entries.push(item("design", design.label, design.glyph, input.onOpenInDesign));
  }
  entries.push(
    item("reveal", platformCopy(input.platform).revealInFileManager, "arrow-square-out", () =>
      support.onReveal(folder)
    ),
    item("copy-path", uiText("shell.switcher.copyWorkspacePath"), "copy", () =>
      support.onCopyPath(folder)
    ),
    {
      ...item("sleep", uiText("chatTree.code.sleep"), "moon", () => support.onSleep(folder)),
      ...(verdict === "allowed"
        ? {}
        : {
            disabled: true,
            hint: uiText(SLEEP_HINTS[verdict])
          })
    }
  );
  if (folder.recentId) {
    entries.push(
      { kind: "separator", id: "sep" },
      item("remove", uiText("chatTree.code.remove"), "minus-circle", () => support.onRemove(folder))
    );
  }
  return entries;
}

/** The Chats tab: the chat project home's own, over the folder's chats. */
export function CodeChatsTab(props: {
  input: CodeHomeHostInput;
  folder: CodeFolder;
  chats: SessionSummary[];
  glance: ProjectGlance;
  rows: ProjectChatRows;
  /** The attached runtime has an approval mode to show; an asleep workspace has none. */
  connected: boolean;
  /** The overview's Instructions card: opens the file, or adds one when there is none. */
  onEditInstructions: () => void;
  keptCopies: KeptWorktreesView;
}): JSX.Element {
  const { input, folder, rows } = props;
  const { support, destinations, commands } = input;
  // The checked-out branch is the attached workspace's; no other folder's is known here.
  const stripOf = (view: ChatStoreView): GitStripView | null =>
    props.connected ? folderStrip(view, input.root) : null;
  const branch = useChatSelector(input.chatStore, (view) => stripOf(view)?.branch ?? null);
  const uncommittedFiles = useChatSelector(input.chatStore, (view) => stripOf(view)?.changedFiles);
  return (
    <ProjectHomeChatsTab
      mode={input.theme}
      project={{ id: workspacePathKey(input.root), name: folder.name }}
      chats={props.chats}
      activity={support.activity}
      glance={props.glance}
      fileCounts={NO_FILE_COUNTS}
      renamingId={rows.renamingId}
      aside={
        <KeptWorktreesBlock
          mode={input.theme}
          model={props.keptCopies}
          projectRoot={input.root}
          revealLabel={input.revealLabel}
          onReveal={(path) => {
            void openManagedPath(path, true).catch((error: unknown) =>
              showToast(unknownErrorMessage(error), { isError: true })
            );
          }}
          chatTitle={(id) => {
            const chat = props.chats.find((entry) => entry.id === id);
            return chat ? chat.title || uiText("keptWorktrees.untitledChat") : null;
          }}
        />
      }
      composer={{ ...input.startComposer, worktree: { branch, uncommittedFiles } }}
      onStartChat={(request) => support.onStartChat(folder, request)}
      onOpenChat={(id) => {
        if (support.openChat(id)) return;
        destinations.leave();
        void commands.selectSession(id);
      }}
      onChatMenu={rows.openMenu}
      onRename={rows.rename}
      onCancelRename={rows.cancelRename}
      approval={
        props.connected
          ? {
              mode: input.view.approvalMode,
              onSelect: (next) => void input.chatStore.setApprovalMode(next)
            }
          : undefined
      }
      glanceActions={{
        onEditInstructions: props.onEditInstructions,
        onShowFiles: () => destinations.selectHomeTab("changes"),
        // The folder is the workspace itself: the overview never offers a gap to fill.
        onAddWorkingFolder: () => undefined,
        onAddReadOnlyFolder: () => undefined
      }}
    />
  );
}

/** The Knowledge or Settings tab: the section list and the section, or the Start notice in its place. */
export function CodeSectionTab(props: {
  mode: ThemeMode;
  tab: ProjectHomeTab;
  section: ProjectHomeSection | undefined;
  env: CodeSectionEnv;
  ownSections: ReadonlySet<ProjectHomeSection>;
  notice: ReactNode;
  onSelect: (section: ProjectHomeSection) => void;
}): JSX.Element {
  const { tab, section, env } = props;
  return (
    <ProjectHomeSectionPage
      mode={props.mode}
      label={uiText(`projectHome.tab.${tab}`)}
      sections={sectionEntries(tab, props.ownSections, "code")}
      selection={section ?? "instructions"}
      onSelect={props.onSelect}
    >
      {props.notice ??
        (tab === "knowledge"
          ? codeKnowledgeSection(section, env)
          : codeSettingsSection(section, env))}
    </ProjectHomeSectionPage>
  );
}

/** Null while the open chat works in a worktree: the strip is that worktree's then. */
function folderStrip(view: ChatStoreView, root: string): GitStripView | null {
  const strip = readGitStrip(view.stream.scalars.gitStrip);
  return strip && workspacePathKey(strip.root) === workspacePathKey(root) ? strip : null;
}

const NO_FILE_COUNTS: ReadonlyMap<string, number> = new Map();
