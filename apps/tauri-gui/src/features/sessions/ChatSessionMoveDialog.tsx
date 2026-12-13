/**
 * "Move to Project…" (Swift `ChatSessionMoveSheet`): choose where one chat
 * goes, read what the move does, optionally take its memories along. The
 * runtime decides whether the move may happen; a refusal shows here in plain
 * words and the dialog stays open.
 */

import { CheckBadge } from "../../ui/primitives/CheckBadge.js";
import { useState, type JSX } from "react";
import {
  isSharedChatProject,
  moveProjectName,
  moveTargets,
  type SessionMoveOutcome
} from "../../application/session-move.js";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { ModalSurface } from "../../ui/primitives/Dialog.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import {
  iconSizes,
  paletteFor,
  radii,
  roleStyle,
  sizeStyle,
  tileSizes,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import { chatDisplayTitle } from "../../application/session-title.js";

export interface ChatSessionMoveDialogProps {
  mode: ThemeMode;
  session: SessionSummary;
  sourceProjectId: string;
  projects: ChatProjectSummary[];
  /** The one move flight; resolves to the refusal's words or what moved. */
  move: (projectId: string, copyMemories: boolean) => Promise<SessionMoveOutcome>;
  /** The chat moved: the dialog closes after this. */
  onMoved: (
    outcome: Extract<SessionMoveOutcome, { kind: "moved" }>,
    target: ChatProjectSummary
  ) => void;
  onCancel: () => void;
}

/** The radio list of places a chat can move to. */
function MoveTargetList({
  mode,
  label,
  targets,
  targetId,
  onSelect
}: {
  mode: ThemeMode;
  label: string;
  targets: ChatProjectSummary[];
  targetId: string | null;
  onSelect: (projectId: string) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 2,
        maxHeight: 216,
        overflowY: "auto"
      }}
    >
      {targets.map((project) => {
        const selected = project.id === targetId;
        return (
          <button
            key={project.id}
            type="button"
            role="radio"
            aria-checked={selected}
            className={selected ? undefined : "cx-hover-row"}
            onClick={() => onSelect(project.id)}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              height: 36,
              padding: "0 8px",
              borderRadius: radii.row,
              textAlign: "start",
              color: palette.ink,
              background: selected ? withAlpha(palette.accent, 0.12) : undefined
            }}
          >
            <ProjectBadge
              mode={mode}
              iconId={project.icon}
              colorId={project.color}
              size={tileSizes.sm}
              glyphSize={iconSizes.tiny}
            />
            <span
              style={{
                flex: 1,
                minWidth: 0,
                ...sizeStyle("body", "medium"),
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}
            >
              {isSharedChatProject(project) ? uiText("chatTree.move.noProject") : project.name}
            </span>
            {selected ? <CheckBadge mode={mode} /> : null}
          </button>
        );
      })}
    </div>
  );
}

export function ChatSessionMoveDialog(props: ChatSessionMoveDialogProps): JSX.Element {
  const { mode, session, projects } = props;
  const palette = paletteFor(mode);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [copyMemories, setCopyMemories] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const targets = moveTargets(projects, props.sourceProjectId);
  const target = targets.find((project) => project.id === targetId) ?? null;
  const source = projects.find((project) => project.id === props.sourceProjectId);

  const submit = (): void => {
    if (!target || busy) return;
    setBusy(true);
    setFailure(null);
    const copy = copyMemories && !isSharedChatProject(target);
    void props
      .move(target.id, copy)
      .then((outcome) => {
        if (outcome.kind === "moved") props.onMoved(outcome, target);
        else setFailure(outcome.text);
      })
      .finally(() => setBusy(false));
  };
  const sourceName = source ? moveProjectName(source) : uiText("chatTree.chats");
  const bullet = (text: string): JSX.Element => (
    <li style={{ ...sizeStyle("body"), color: palette.inkSecondary }}>{text}</li>
  );

  return (
    <ModalSurface
      mode={mode}
      label={uiText("chatTree.move.title", { title: chatDisplayTitle(session.title) })}
      onDismiss={props.onCancel}
      dismissible={!busy}
      panelStyle={{ width: "min(440px, calc(100vw - 48px))" }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
        style={{ display: "flex", flexDirection: "column", gap: 16, padding: 24 }}
      >
        <h2 style={{ margin: 0, ...roleStyle("modalTitle"), color: palette.ink }}>
          {uiText("chatTree.move.title", { title: chatDisplayTitle(session.title) })}
        </h2>
        <MoveTargetList
          mode={mode}
          label={uiText("chatTree.move.title", { title: chatDisplayTitle(session.title) })}
          targets={targets}
          targetId={targetId}
          onSelect={setTargetId}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <strong style={{ ...sizeStyle("body", "semibold"), color: palette.inkMuted }}>
            {uiText("chatTree.move.happens")}
          </strong>
          <ul
            style={{
              margin: 0,
              paddingInlineStart: 20,
              display: "flex",
              flexDirection: "column",
              gap: 4
            }}
          >
            {bullet(uiText("chatTree.move.follows"))}
            {bullet(uiText("chatTree.move.stays", { source: sourceName }))}
          </ul>
        </div>
        {target && !isSharedChatProject(target) ? (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              ...sizeStyle("body"),
              color: palette.ink
            }}
          >
            <input
              type="checkbox"
              className="cx-checkbox"
              checked={copyMemories}
              disabled={busy}
              onChange={(event) => setCopyMemories(event.target.checked)}
            />
            <span>{uiText("chatTree.move.copyMemories", { target: target.name })}</span>
          </label>
        ) : null}
        {failure ? (
          <InlineError mode={mode} size="body">
            {failure}
          </InlineError>
        ) : null}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button mode={mode} variant="secondary" disabled={busy} onClick={props.onCancel}>
            {uiText("nav.sessionList.cancel")}
          </Button>
          <Button mode={mode} variant="primary" type="submit" disabled={!target || busy}>
            {uiText("chatTree.move.confirm")}
          </Button>
        </div>
      </form>
    </ModalSurface>
  );
}
