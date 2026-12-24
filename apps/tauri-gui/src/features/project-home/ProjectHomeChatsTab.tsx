/**
 * The Chats tab (Swift `ProjectHomeChatsTab`): the chat's own composer centered on top (the
 * new chat starts with what is typed and picked there), the project's
 * chats below under the sidebar's date headings — rows on the page like the sidebar's, an automation's
 * runs folded into one — and a compact overview of what the project holds beside them.
 */

import { useMemo, useState, type JSX, type ReactNode } from "react";
import { sessionRowStatus, type SessionActivityMap } from "../../application/session-activity.js";
import type { ApprovalMode } from "../../domain/approval-mode.js";
import { ComposerApprovalModePicker } from "../chat/ComposerApprovalMode.js";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PanelGroupLabel } from "../../ui/primitives/PanelList.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { foldAutomationRuns, foldMark, type ChatListItem } from "../sessions/automation-fold.js";
import { groupSessionsByDate } from "../sessions/session-date-groups.js";
import { GLANCE_WIDTH, ProjectHomeGlance, type GlanceActions } from "./ProjectHomeGlance.js";
import { ProjectChatRow } from "./ProjectChatRow.js";
import { ProjectFoldRow } from "./ProjectFoldRow.js";
import type { StartRequest } from "../../application/start-chat.js";
import { StartComposer, type StartComposerPort } from "../chat/StartComposer.js";
import type { ProjectGlance } from "./project-home-model.js";

export interface ProjectHomeChatsTabProps {
  mode: ThemeMode;
  /** The fold ids' scope and the composer's placeholder name. */
  project: Pick<ChatProjectSummary, "id" | "name">;
  chats: readonly SessionSummary[];
  activity: SessionActivityMap;
  glance: ProjectGlance;
  /** Files each chat made, by chat id. */
  fileCounts: ReadonlyMap<string, number>;
  renamingId: string | null;
  /** The chat composer's model, thinking and add-menu wiring. */
  composer: StartComposerPort;
  onStartChat: (request: StartRequest) => Promise<void>;
  onOpenChat: (id: string) => void;
  onChatMenu: (session: SessionSummary, x: number, y: number) => void;
  onRename: (id: string, title: string) => void;
  onCancelRename: () => void;
  glanceActions: GlanceActions;
  /** More cards under the overview (a code project's kept sub-agent copies). */
  aside?: ReactNode;
  /** The approval mode of the runtime in front, where it has one (a code workspace's home). */
  approval?: { mode: ApprovalMode; onSelect: (mode: ApprovalMode) => void } | undefined;
}

export function ProjectHomeChatsTab(props: ProjectHomeChatsTabProps): JSX.Element {
  const { mode, project, chats } = props;
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const groups = useMemo(
    () =>
      groupSessionsByDate(chats, new Date()).map((group) => ({
        id: group.id,
        items: foldAutomationRuns(chats, `home/${project.id}`, group.sessions)
      })),
    [chats, project.id]
  );
  const row = (session: SessionSummary): JSX.Element => {
    const activity = props.activity[session.id];
    const status = sessionRowStatus(activity);
    return (
      <ProjectChatRow
        mode={mode}
        session={session}
        badge={status ?? (activity?.done === true ? "done" : null)}
        fileCount={props.fileCounts.get(session.id) ?? 0}
        renaming={props.renamingId === session.id}
        onOpen={props.onOpenChat}
        onMenu={props.onChatMenu}
        onRename={props.onRename}
        onCancelRename={props.onCancelRename}
      />
    );
  };
  const item = (entry: ChatListItem): JSX.Element => {
    if (entry.kind === "chat") {
      return <li key={entry.id}>{row(entry.session)}</li>;
    }
    const { runs } = entry;
    return (
      <li key={entry.id}>
        <ProjectFoldRow
          mode={mode}
          name={runs.name}
          count={runs.sessions.length}
          updatedAt={runs.sessions[0]?.updatedAt ?? 0}
          open={unfolded.has(runs.id)}
          mark={foldMark(runs, props.activity, null)}
          onToggle={() =>
            setUnfolded((current) => {
              const next = new Set(current);
              if (!next.delete(runs.id)) next.add(runs.id);
              return next;
            })
          }
        >
          <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {runs.sessions.map((run) => (
              <li key={run.id}>{row(run)}</li>
            ))}
          </ul>
        </ProjectFoldRow>
      </li>
    );
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
        <StartComposer
          mode={mode}
          surface="chat"
          placeholder={uiText("projectHome.startIn", { name: project.name })}
          port={props.composer}
          onStart={props.onStartChat}
          barSlot={
            props.approval ? (
              <ComposerApprovalModePicker
                mode={mode}
                approvalMode={props.approval.mode}
                onSelect={props.approval.onSelect}
              />
            ) : undefined
          }
        />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 24 }}>
        <div
          style={{
            flex: "1 1 360px",
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 6
          }}
        >
          {chats.length === 0 ? (
            <EmptyState mode={mode} glyph="chats" compact>
              {uiText("chatTree.empty")}
            </EmptyState>
          ) : (
            groups.map((group) => (
              <section key={group.id} aria-label={uiText(`sessions.group.${group.id}`)}>
                <div style={{ padding: "0 12px" }}>
                  <PanelGroupLabel mode={mode} title={uiText(`sessions.group.${group.id}`)} />
                </div>
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
                  {group.items.map((entry) => item(entry))}
                </ul>
              </section>
            ))
          )}
        </div>
        <div
          style={{
            flex: `1 1 ${GLANCE_WIDTH}px`,
            maxWidth: GLANCE_WIDTH,
            minWidth: 0,
            display: "flex",
            flexDirection: "column",
            gap: 16
          }}
        >
          <ProjectHomeGlance mode={mode} glance={props.glance} actions={props.glanceActions} />
          {props.aside}
        </div>
      </div>
    </div>
  );
}
