/**
 * "In a chat project": the design goes to a chat project's library as a copy.
 * Lists the chat projects with the one the design came from preselected and
 * marked; the runtime's refusal stays in the dialog; a finished copy offers to
 * open the project. Reference: `Design/DesignHandoffSheet.swift`.
 */

import { CheckBadge } from "../../ui/primitives/CheckBadge.js";
import { type JSX } from "react";
import type { HandOffChatTarget } from "../../application/design-hand-off.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import {
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import { useRadioRoving } from "./use-radio-roving.js";

export type HandOffPhase =
  | { kind: "choosing" }
  | { kind: "running" }
  /** The copy is in `projectName`'s library at `path`; `openRef` is its first page. */
  | { kind: "done"; projectName: string; path: string; openRef?: string }
  | { kind: "failed"; message: string };

export interface DesignHandOffDialogProps {
  mode: ThemeMode;
  designName: string;
  targets: readonly HandOffChatTarget[];
  selectedId: string | null;
  onSelect: (projectId: string) => void;
  phase: HandOffPhase;
  onConfirm: () => void;
  /** "Show page" of a finished copy (the project when no page is named). */
  onOpenProject: () => void;
  onClose: () => void;
}

function TargetRow(props: {
  mode: ThemeMode;
  target: HandOffChatTarget;
  selected: boolean;
  onSelect: () => void;
}): JSX.Element {
  const { mode, target, selected } = props;
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      tabIndex={selected ? 0 : -1}
      className="cx-hover-row"
      onClick={props.onSelect}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "100%",
        padding: "6px 8px",
        borderRadius: radii.row,
        textAlign: "start",
        color: palette.ink,
        background: selected ? withAlpha(palette.accent, 0.08) : undefined
      }}
    >
      <ProjectBadge
        mode={mode}
        iconId={target.project.icon}
        colorId={target.project.color}
        size={tileSizes.md}
        glyphSize={iconSizes.inline}
      />
      <span
        style={{
          minWidth: 0,
          ...sizeStyle("body", "medium"),
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        {target.project.name}
      </span>
      {target.isOrigin ? (
        <span
          title={uiText("designFolders.handoff.originHelp")}
          style={{
            flexShrink: 0,
            padding: "0 6px",
            height: 18,
            display: "inline-flex",
            alignItems: "center",
            borderRadius: radii.tile,
            ...sizeStyle("badge", "semibold"),
            color: palette.accent,
            background: withAlpha(palette.accent, 0.12)
          }}
        >
          {uiText("designFolders.handoff.origin")}
        </span>
      ) : null}
      <span style={{ flex: 1 }} />
      {selected ? <CheckBadge mode={mode} /> : null}
    </button>
  );
}

function ChatSide(props: DesignHandOffDialogProps): JSX.Element {
  const { mode, phase } = props;
  const palette = paletteFor(mode);
  const roving = useRadioRoving<HTMLDivElement>(true);
  if (phase.kind === "done") {
    return (
      <div role="status" style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.success }}>
          <PhosphorGlyph id="check-circle" size={iconSizes.toolbar} />
        </span>
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
            {uiText("designFolders.handoff.done", { project: phase.projectName })}
          </span>
          <code
            data-selectable=""
            style={{
              ...sizeStyle("caption"),
              color: palette.inkSecondary,
              overflowWrap: "anywhere"
            }}
          >
            {phase.path}
          </code>
        </div>
      </div>
    );
  }
  if (props.targets.length === 0) {
    return (
      <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkSecondary }}>
        {uiText("designFolders.handoff.noChatProjects")}
      </p>
    );
  }
  const running = phase.kind === "running";
  return (
    <>
      <fieldset disabled={running} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <div
          role="radiogroup"
          ref={roving.ref}
          onKeyDown={roving.onKeyDown}
          aria-label={uiText("designFolders.handoff.chatList")}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            maxHeight: 260,
            overflowY: "auto",
            opacity: running ? 0.6 : 1
          }}
        >
          {props.targets.map((target) => (
            <TargetRow
              key={target.project.id}
              mode={mode}
              target={target}
              selected={target.project.id === props.selectedId}
              onSelect={() => props.onSelect(target.project.id)}
            />
          ))}
        </div>
      </fieldset>
      <p style={{ margin: "10px 0 0", ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
        {uiText("designFolders.handoff.landsAsCopy")}
      </p>
      {phase.kind === "failed" ? (
        <p
          role="alert"
          style={{
            margin: "8px 0 0",
            ...sizeStyle("bodySmall"),
            color: palette.danger,
            overflowWrap: "anywhere"
          }}
        >
          {phase.message}
        </p>
      ) : null}
    </>
  );
}

export function DesignHandOffDialog(props: DesignHandOffDialogProps): JSX.Element {
  const { mode, phase } = props;
  const running = phase.kind === "running";
  const done = phase.kind === "done";
  const canConfirm = !running && props.selectedId !== null && props.targets.length > 0;
  return (
    <Dialog
      mode={mode}
      title={uiText("designFolders.handoff.title", { name: props.designName })}
      glyph={uiAction("design.toChat").glyph}
      width={460}
      dismissible={!running}
      onClose={props.onClose}
      footer={
        done ? (
          <>
            <Button mode={mode} variant="secondary" onClick={props.onClose}>
              {uiText("designFolders.handoff.close")}
            </Button>
            <Button mode={mode} variant="primary" autoFocus onClick={props.onOpenProject}>
              {uiText(
                phase.openRef
                  ? "designFolders.handoff.showPage"
                  : "designFolders.handoff.openProject"
              )}
            </Button>
          </>
        ) : (
          <>
            <Button mode={mode} variant="secondary" disabled={running} onClick={props.onClose}>
              {uiText("design.common.cancel")}
            </Button>
            <Button mode={mode} variant="primary" disabled={!canConfirm} onClick={props.onConfirm}>
              {uiText("designFolders.handoff.confirm")}
            </Button>
          </>
        )
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <ChatSide {...props} />
      </div>
    </Dialog>
  );
}
