/**
 * Session approval mode in the composer: the mode chip's menu (Ask before
 * edits · Accept edits · Full auto · Plan), tinted by what the mode risks —
 * Full auto = warning, Plan = accent. The runtime owns the mode
 * (`AgentState.approvalMode`, `setApprovalMode`); the control only sends the
 * command and reconciles from the next snapshot. Plan approval itself is the
 * card on the plan turn (`PlanApprovalCard`). The label folds into the glyph
 * below the composer's S width (`composer.css`).
 */

import { type JSX } from "react";
import {
  APPROVAL_MODES,
  approvalModeChrome,
  type ApprovalMode,
  type ApprovalModeResult
} from "../../domain/approval-mode.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

const MODE_OPTIONS: ReadonlyArray<PopupMenuOption<ApprovalMode>> = APPROVAL_MODES.map((mode) => {
  const chrome = approvalModeChrome(mode);
  return { value: mode, label: chrome.label, glyph: chrome.glyph, description: chrome.help };
});

/** The chip's ink, fill and stroke for a mode. */
function modeTone(mode: ThemeMode, approvalMode: ApprovalMode) {
  const palette = paletteFor(mode);
  const tint = (color: string) => ({
    color,
    background: withAlpha(color, 0.12),
    border: `1px solid ${withAlpha(color, 0.34)}`
  });
  if (approvalMode === "full-auto") return tint(palette.warning);
  if (approvalMode === "plan") return tint(palette.accent);
  return {
    color: palette.inkSecondary,
    background: "transparent",
    border: `1px solid ${palette.borderSoft}`
  };
}

interface ApprovalProps {
  approvalMode?: ApprovalMode | undefined;
  onSetApprovalMode?: ((mode: ApprovalMode) => Promise<ApprovalModeResult>) | undefined;
  workingFolder?: string | null | undefined;
}

/**
 * The mode this composer offers. Where a chat may hold a working folder it exists only once
 * one is attached: without one the chat writes only its own deliverables.
 */
export function offeredApproval(
  props: ApprovalProps,
  profile: { approvalMode: boolean },
  controls: { workingFolder: boolean }
) {
  const actsOnFiles = !controls.workingFolder || Boolean(props.workingFolder);
  return profile.approvalMode && actsOnFiles && props.onSetApprovalMode && props.approvalMode
    ? { value: props.approvalMode, set: props.onSetApprovalMode }
    : null;
}

export function ComposerApprovalModePicker({
  mode,
  approvalMode,
  onSelect
}: {
  mode: ThemeMode;
  approvalMode: ApprovalMode;
  onSelect: (mode: ApprovalMode) => void;
}): JSX.Element {
  const chrome = approvalModeChrome(approvalMode);
  return (
    <PopupMenuButton
      mode={mode}
      variant="plain"
      ariaLabel={uiText("chat.approval.mode")}
      title={uiText("chat.approval.modeTitle", { label: chrome.label, help: chrome.help })}
      options={MODE_OPTIONS}
      heading={uiText("chat.approval.menuHeading")}
      value={approvalMode}
      align="start"
      className="cx-composer-ctl cx-bar-pill cx-mode-chip"
      onSelect={(next) => {
        if (next !== approvalMode) onSelect(next);
      }}
      style={{
        ...modeTone(mode, approvalMode),
        fontFamily: fontStacks.chrome,
        ...sizeStyle("caption", "semibold"),
        whiteSpace: "nowrap",
        flexShrink: 0
      }}
      trigger={
        <>
          <PhosphorGlyph id={chrome.glyph} size={iconSizes.title} />
          <span className="cx-mode-label" data-approval-mode={approvalMode}>
            {chrome.label}
          </span>
          <span className="cx-mode-caret" aria-hidden="true">
            <PhosphorGlyph id="caret-down" size={iconSizes.caption} />
          </span>
        </>
      }
    />
  );
}
