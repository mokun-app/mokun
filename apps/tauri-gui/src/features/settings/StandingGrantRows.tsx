/** The entries of "Always allowed" at one row height, and the dialog that offers those without effect. */

import { useState, type JSX } from "react";
import {
  STANDING_GRANT_GLYPH,
  cleanupReason,
  standingGrantDetail,
  standingGrantKey,
  standingGrantTitle,
  type StandingGrant
} from "../../domain/standing-grants.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { Dialog } from "../../ui/primitives/Dialog.js";
import { DialogActions } from "../../ui/primitives/DialogActions.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { CheckRow } from "../import/ImportControls.js";

/** @provenance design */
const ROW_HEIGHT = 40;
/** Rows before the list scrolls. @provenance design */
export const VISIBLE_GRANT_ROWS = 6;
/** A cut seventh row says that the list goes on. @provenance derived */
const MAX_LIST_HEIGHT = (VISIBLE_GRANT_ROWS + 0.5) * ROW_HEIGHT;
/** @provenance design */
const CLEANUP_WIDTH = 520;

const ELLIPSIS = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

function GrantRow({
  mode,
  grant,
  homeDir,
  onRemove
}: {
  mode: ThemeMode;
  grant: StandingGrant;
  homeDir: string;
  onRemove: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const title = standingGrantTitle(grant, homeDir);
  const detail = standingGrantDetail(grant);
  return (
    <li style={{ display: "flex", alignItems: "center", gap: 12, height: ROW_HEIGHT }}>
      <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
        <PhosphorGlyph id={STANDING_GRANT_GLYPH[grant.kind]} size={iconSizes.inline} />
      </span>
      <span
        title={grant.value}
        style={{
          flex: 1,
          minWidth: 0,
          ...ELLIPSIS,
          ...(grant.kind === "connectorTool"
            ? sizeStyle("body")
            : { fontFamily: fontStacks.mono, ...sizeStyle("monoCaption") }),
          color: palette.ink
        }}
      >
        {title}
      </span>
      {detail ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted, whiteSpace: "nowrap" }}>
          {detail}
        </span>
      ) : null}
      <ToolbarButton
        mode={mode}
        glyph="x"
        label={uiText("shellSecurity.grants.remove", { entry: title })}
        onClick={onRemove}
      />
    </li>
  );
}

export function StandingGrantRows({
  mode,
  label,
  grants,
  homeDir,
  onRemove
}: {
  mode: ThemeMode;
  label: string;
  grants: readonly StandingGrant[];
  homeDir: string;
  onRemove: (grant: StandingGrant) => void;
}): JSX.Element {
  return (
    <ul
      aria-label={label}
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        maxHeight: MAX_LIST_HEIGHT,
        overflowY: "auto"
      }}
    >
      {grants.map((grant) => (
        <GrantRow
          key={standingGrantKey(grant)}
          mode={mode}
          grant={grant}
          homeDir={homeDir}
          onRemove={() => onRemove(grant)}
        />
      ))}
    </ul>
  );
}

/** "Clean up": the entries that do nothing, checked, each with its reason. */
export function StandingGrantsCleanupDialog({
  mode,
  candidates,
  homeDir,
  onClose,
  onRemove
}: {
  mode: ThemeMode;
  candidates: readonly StandingGrant[];
  homeDir: string;
  onClose: () => void;
  onRemove: (grants: readonly StandingGrant[]) => void;
}): JSX.Element {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const chosen = candidates.filter((grant) => !kept.has(standingGrantKey(grant)));
  const toggle = (key: string): void => {
    const next = new Set(kept);
    if (!next.delete(key)) next.add(key);
    setKept(next);
  };
  return (
    <Dialog
      mode={mode}
      title={uiText("shellSecurity.grants.cleanUpTitle")}
      width={CLEANUP_WIDTH}
      onClose={onClose}
      footer={
        <DialogActions>
          <Button mode={mode} onClick={onClose}>
            {uiText("settings.common.cancel")}
          </Button>
          <Button
            mode={mode}
            variant="primary"
            disabled={chosen.length === 0}
            onClick={() => onRemove(chosen)}
          >
            {uiText("shellSecurity.grants.removeCount", { amount: chosen.length })}
          </Button>
        </DialogActions>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {candidates.map((grant) => {
          const key = standingGrantKey(grant);
          return (
            <CheckRow
              key={key}
              mode={mode}
              label={standingGrantTitle(grant, homeDir)}
              checked={!kept.has(key)}
              onChange={() => toggle(key)}
              trailing={
                <span style={{ ...sizeStyle("bodySmall"), color: paletteFor(mode).inkMuted }}>
                  {cleanupReason(grant)}
                </span>
              }
            />
          );
        })}
      </div>
    </Dialog>
  );
}
