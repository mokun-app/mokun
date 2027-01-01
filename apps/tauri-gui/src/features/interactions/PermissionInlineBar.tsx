/**
 * Composer-owned tool approval card — Swift `PermissionInlineBar`: Allow once
 * (⏎), Always (A, only when the runtime offered a rememberable scope), Deny
 * (esc). The decision itself stays runtime-owned (`resolvePermission`); the
 * card's text and the scopes it may remember (command prefixes, MCP tool,
 * folder, rule) arrive on `prompt.presentation`. Several scopes open a menu.
 * Safety-flagged commands never get "Always"; a `secret_write` refusal gets
 * only Close. Shortcuts never fire from a text field, so Enter in the
 * composer keeps sending the draft instead of approving.
 */

import type { JSX } from "react";
import type { PendingPermissionView } from "../../application/interaction-store.js";
import type { PermissionAlwaysOptionView } from "../../application/permission-always-option.js";
import { askFlags, isMcpToolName, safetyFootnote } from "../../application/permission-prompt.js";
import { Button } from "../../ui/primitives/Button.js";
import { PopupMenuButton, type PopupMenuOption } from "../../ui/primitives/PopupMenuButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  weights,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import {
  InlinePromptHeader,
  KeyHint,
  PERMISSION_ARM_DELAY_MS,
  inlinePromptBodyStyle,
  usePromptShortcuts
} from "./inline-prompt-chrome.js";
import { PermissionCallDetail } from "./PermissionCallDetail.js";
import { useDockSection } from "./dock-section.js";
import { buttonSpec } from "../../ui/theme/button-spec.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export interface PermissionInlineBarProps {
  mode: ThemeMode;
  prompt: PendingPermissionView;
  busy: boolean;
  error: string | null;
  onAllow: () => void;
  /** Remember the chosen scope, then allow. Hidden when no scope is offered. */
  onAllowAlways?: (optionId: string) => void;
  onDeny: () => void;
}

function headerGlyph(prompt: PendingPermissionView): string {
  if (prompt.isPathPrompt) return "folder";
  if (isMcpToolName(prompt.toolName)) return "puzzle-piece";
  if (prompt.toolName === "browser") return "globe";
  return "terminal";
}

function SafetyNote({
  mode,
  prompt,
  refused
}: {
  mode: ThemeMode;
  prompt: PendingPermissionView;
  refused: boolean;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="note"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 8,
        padding: "8px 10px",
        borderRadius: radii.control,
        background: withAlpha(palette.danger, 0.1),
        border: `1px solid ${withAlpha(palette.danger, 0.28)}`
      }}
    >
      <span style={{ color: palette.danger, flexShrink: 0, paddingTop: 1 }}>
        <PhosphorGlyph id={refused ? "hand-palm" : "warning"} size={iconSizes.inline} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <span style={{ ...sizeStyle("caption", "semibold"), color: palette.ink }}>
          {prompt.safetyWarning}
        </span>
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {safetyFootnote(prompt)}
        </span>
      </span>
    </div>
  );
}

const alwaysMenuOption = (option: PermissionAlwaysOptionView): PopupMenuOption<string> => ({
  value: option.id,
  label: option.shortLabel ?? option.label,
  ...(option.group ? { group: option.group } : {})
});

function PermissionActions({
  mode,
  busy,
  flags: { canAllow, refused },
  dryRun,
  always,
  alwaysLabel,
  onAllow,
  onAllowAlways,
  onDeny
}: {
  mode: ThemeMode;
  busy: boolean;
  flags: ReturnType<typeof askFlags>;
  /** A dry run's question: the answers are "Skip" and "Run for real". */
  dryRun: boolean;
  always: ReadonlyArray<PermissionAlwaysOptionView>;
  alwaysLabel: string;
  onAllow: () => void;
  onAllowAlways: ((optionId: string) => void) | undefined;
  onDeny: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <Button
        mode={mode}
        variant="ghost"
        size="medium"
        disabled={busy}
        onClick={onDeny}
        title={
          refused ? uiText("interactions.dismiss") : uiText("interactions.permission.denyHelp")
        }
        aria-keyshortcuts="Escape"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          flexShrink: 0,
          whiteSpace: "nowrap",
          color: palette.danger,
          fontWeight: weights.semibold
        }}
      >
        <span>
          {refused
            ? uiText("interactions.permission.close")
            : dryRun
              ? uiText("agents.dryRun.ask.skip")
              : uiText("interactions.permission.deny")}
        </span>
        <KeyHint>esc</KeyHint>
      </Button>
      <span style={{ flex: 1 }} />
      {always.length > 0 && onAllowAlways ? (
        always.length === 1 ? (
          <Button
            mode={mode}
            variant="secondary"
            size="medium"
            disabled={busy}
            onClick={() => onAllowAlways(always[0]!.id)}
            title={always[0]!.help}
            aria-keyshortcuts="A"
            style={{ flexShrink: 1 }}
          >
            <span
              style={{
                minWidth: 0,
                maxWidth: 220,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {alwaysLabel}
            </span>
            <KeyHint>A</KeyHint>
          </Button>
        ) : (
          <PopupMenuButton
            mode={mode}
            variant="bezel"
            ariaLabel={alwaysLabel}
            fallbackLabel={alwaysLabel}
            options={always.map(alwaysMenuOption)}
            value={null}
            disabled={busy}
            onSelect={onAllowAlways}
            align="end"
            style={{ height: buttonSpec.sizes.medium.height, maxWidth: 220, flexShrink: 1 }}
          />
        )
      ) : null}
      {!canAllow ? null : (
        <Button
          mode={mode}
          variant="primary"
          size="medium"
          disabled={busy}
          onClick={onAllow}
          aria-keyshortcuts="Enter"
          style={{
            flexShrink: 0,
            whiteSpace: "nowrap",
            display: "inline-flex",
            alignItems: "center",
            gap: 6
          }}
        >
          <span>
            {busy
              ? uiText("interactions.working")
              : dryRun
                ? uiText("agents.dryRun.ask.run")
                : uiText("interactions.permission.allowOnce")}
          </span>
          {busy ? null : <KeyHint>⏎</KeyHint>}
        </Button>
      )}
    </div>
  );
}

/** Why the call is asked although the approval mode would run it. */
function WhyAsked({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <p
      style={{
        margin: 0,
        ...roleStyle("bodySmall", "inherit"),
        color: paletteFor(mode).inkSecondary,
        overflowWrap: "anywhere"
      }}
    >
      {text}
    </p>
  );
}

export function PermissionInlineBar({
  mode,
  prompt,
  busy,
  error,
  onAllow,
  onAllowAlways,
  onDeny
}: PermissionInlineBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const flags = askFlags(prompt);
  const { presentation } = prompt;
  const always = flags.refused || !onAllowAlways ? [] : presentation.alwaysOptions;
  const dock = useDockSection();
  usePromptShortcuts(!busy && dock.active, {
    onEnter: flags.canAllow ? onAllow : undefined,
    onEscape: onDeny,
    letters:
      always.length === 1 && onAllowAlways ? { a: () => onAllowAlways(always[0]!.id) } : undefined,
    armDelayMs: PERMISSION_ARM_DELAY_MS,
    armKey: prompt.toolCallId
  });

  return (
    <section
      aria-label={uiText("interactions.permission.label", { tool: prompt.toolName })}
      className="cx-permission-card"
      style={inlinePromptBodyStyle()}
    >
      <InlinePromptHeader
        mode={mode}
        glyph={headerGlyph(prompt)}
        title={presentation.title}
        subtitle={presentation.subtitle}
        trailing={dock.tabs}
      />
      {prompt.dryRun?.hint ? (
        <p style={{ margin: 0, ...roleStyle("caption", "inherit"), color: palette.inkMuted }}>
          {uiText(`agents.permissions.toolHint.${prompt.dryRun.hint}`)}
        </p>
      ) : null}
      {presentation.fields && presentation.sentence ? (
        <p style={{ margin: 0, ...roleStyle("body", "inherit"), color: palette.ink }}>
          {presentation.sentence}
        </p>
      ) : null}
      <PermissionCallDetail mode={mode} presentation={presentation} />
      {presentation.why ? <WhyAsked mode={mode} text={presentation.why} /> : null}
      {prompt.purpose ? (
        // The agent's own words, below the runtime's description and marked as
        // theirs: page text can steer what the agent writes here.
        <p
          title={uiText("interactions.permission.purposeHelp")}
          data-selectable=""
          style={{
            margin: 0,
            ...roleStyle("caption", "inherit"),
            color: palette.inkMuted,
            overflowWrap: "anywhere"
          }}
        >
          <span style={{ fontWeight: weights.semibold }}>
            {uiText("interactions.permission.agentLabel")}
          </span>{" "}
          {prompt.purpose}
        </p>
      ) : null}
      {flags.flagged ? <SafetyNote mode={mode} prompt={prompt} refused={flags.refused} /> : null}
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
      <PermissionActions
        mode={mode}
        busy={busy}
        flags={flags}
        dryRun={prompt.dryRun !== undefined}
        always={always}
        alwaysLabel={presentation.alwaysLabel}
        onAllow={onAllow}
        onAllowAlways={onAllowAlways}
        onDeny={onDeny}
      />
    </section>
  );
}
