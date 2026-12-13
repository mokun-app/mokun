/**
 * Swift `SkillsView.skillInstallPanel`: one compact dashed drop row — tray
 * glyph (spinner while installing), "Add a skill" + info popover and a
 * one-line hint, the install-scope pop-up and "Choose…". The renderer never
 * sees a path — the picker grant is consumed by the native shell
 * (`importPackage`).
 *
 * Metrics: 16/14 pt card inset, HStack spacing 14, 28 pt glyph column,
 * radius 12 with a 1.5 pt [7, 5] dash.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import type { JSX } from "react";
import { useRef, useState } from "react";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  radii,
  iconSizes,
  roleStyle,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { Button } from "../../ui/primitives/Button.js";
import { PopoverPanel } from "../../ui/primitives/Popover.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

export type SkillInstallScope = "global" | "project";

function scopeOptions(): ReadonlyArray<{ value: SkillInstallScope; label: string }> {
  return [
    { value: "global", label: uiText("skills.import.scopeGlobal") },
    { value: "project", label: uiText("skills.import.scopeProject") }
  ];
}

function scopeHint(scope: SkillInstallScope): string {
  return uiText(scope === "global" ? "skills.import.hintGlobal" : "skills.import.hintProject");
}

function infoSections(): ReadonlyArray<readonly [string, string]> {
  return [
    [uiText("skills.import.formatsTitle"), uiText("skills.import.formatsBody")],
    [uiText("skills.import.foundTitle"), uiText("skills.import.foundBody")]
  ];
}

const INFO_WIDTH = 300;

export interface SkillImportPanelProps {
  mode: ThemeMode;
  installScope: SkillInstallScope;
  onInstallScopeChange: (scope: SkillInstallScope) => void;
  importing: boolean;
  importError: string | null;
  onChooseFile: () => void;
}

/** SVG dash so the [7, 5] pattern and 1.5 pt weight match Swift exactly. */
function DashedFrame({ color }: { color: string }): JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width="100%"
      height="100%"
      style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "visible" }}
    >
      <rect
        x="0.75"
        y="0.75"
        rx="11.25"
        style={{ width: "calc(100% - 1.5px)", height: "calc(100% - 1.5px)" }}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeDasharray="7 5"
      />
    </svg>
  );
}

/** Swift `SettingsInfoButton("Where skills come from")`. */
function SkillSourcesInfo({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  return (
    <span style={{ position: "relative", display: "inline-flex", flexShrink: 0 }}>
      <button
        ref={anchorRef}
        type="button"
        aria-label={uiText("skills.import.sourcesInfo")}
        aria-expanded={open}
        title={uiText("skills.import.sourcesInfo")}
        onClick={() => setOpen((value) => !value)}
        style={{ color: palette.inkMuted, display: "inline-flex" }}
      >
        <PhosphorGlyph id="info" size={iconSizes.control} />
      </button>
      {open ? (
        <PopoverPanel
          mode={mode}
          label={uiText("skills.import.sourcesInfo")}
          width={INFO_WIDTH}
          arrowX={INFO_WIDTH / 2}
          anchorRef={anchorRef}
          onClose={() => setOpen(false)}
          style={{ top: "calc(100% + 12px)", left: 6 - INFO_WIDTH / 2 }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {infoSections().map(([title, body]) => (
              <div key={title} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ ...sizeStyle("body", "semibold"), color: palette.ink }}>
                  {title}
                </span>
                <span
                  style={{ ...sizeStyle("body"), lineHeight: 1.45, color: palette.inkSecondary }}
                >
                  {body}
                </span>
              </div>
            ))}
          </div>
        </PopoverPanel>
      ) : null}
    </span>
  );
}

export function SkillImportPanel({
  mode,
  installScope,
  onInstallScopeChange,
  importing,
  importError,
  onChooseFile
}: SkillImportPanelProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("skills.import.title")}
      style={{ display: "flex", flexDirection: "column", gap: 8, flexShrink: 0 }}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          alignItems: "center",
          gap: 14,
          padding: "14px 16px",
          borderRadius: radii.panel,
          background: palette.panelBackground
        }}
      >
        <DashedFrame
          color={importError ? withAlpha(palette.danger, 0.65) : withAlpha(palette.borderSoft, 0.9)}
        />
        <span
          style={{
            width: 28,
            flexShrink: 0,
            display: "inline-flex",
            justifyContent: "center",
            color: palette.accent
          }}
        >
          {importing ? (
            <Spinner size="small" label={uiText("skills.import.installing")} tone="inherit" />
          ) : (
            <PhosphorGlyph id="tray-arrow-down" size={iconSizes.prominent} />
          )}
        </span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ ...roleStyle("sectionTitle"), color: palette.ink }}>
              {uiText(importing ? "skills.import.installingTitle" : "skills.import.title")}
            </span>
            <SkillSourcesInfo mode={mode} />
          </span>
          <span style={{ ...roleStyle("body", "inherit"), color: palette.inkSecondary }}>
            {uiText("skills.import.hint")}
          </span>
        </span>
        <span title={scopeHint(installScope)} style={{ display: "inline-flex", flexShrink: 0 }}>
          <PopupMenuButton
            mode={mode}
            ariaLabel={uiText("skills.import.scope")}
            options={scopeOptions()}
            value={installScope}
            disabled={importing}
            onSelect={onInstallScopeChange}
          />
        </span>
        <Button
          mode={mode}
          variant="secondary"
          aria-label={uiText("skills.import.choose")}
          disabled={importing}
          onClick={onChooseFile}
          style={{ flexShrink: 0 }}
        >
          <PhosphorGlyph id="file-plus" size={iconSizes.control} />
          {uiText("skills.import.chooseButton")}
        </Button>
      </div>
      {importError ? (
        <InlineError mode={mode} size="body">
          {importError}
        </InlineError>
      ) : null}
    </section>
  );
}
