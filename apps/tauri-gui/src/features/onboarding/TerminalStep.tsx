/** Step 6: the `mokun` command, which the installation brings along, beside a picture of what it opens. */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { OnboardingLink } from "./OnboardingChrome.js";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { OnboardingList, OnboardingRow, StatusChip } from "./OnboardingRow.js";
import { StepHeading } from "./StepHeading.js";
import { TerminalPicture } from "./TerminalPicture.js";

const TRIES = [
  { command: "mokun", text: "onboarding.terminal.tryOpen" },
  { command: "mokun -c", text: "onboarding.terminal.tryContinue" },
  { command: 'mokun -p "…"', text: "onboarding.terminal.tryOnce" }
] as const;

function Tries({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 12, padding: "0 16px" }}>
      <h2 style={{ margin: 0, ...sizeStyle("bodySmall", "semibold"), color: palette.inkSecondary }}>
        {uiText("onboarding.terminal.tryTitle")}
      </h2>
      {TRIES.map(({ command, text }) => (
        <div key={command} style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <code
            style={{
              width: 116,
              flexShrink: 0,
              boxSizing: "border-box",
              padding: "4px 8px",
              borderRadius: radii.toolbarButton,
              background: palette.panelMuted,
              color: palette.ink,
              whiteSpace: "nowrap",
              ...sizeStyle("caption", "medium"),
              fontFamily: fontStacks.mono
            }}
          >
            {command}
          </code>
          <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
            {uiText(text)}
          </span>
        </div>
      ))}
    </section>
  );
}

export function TerminalStep({
  mode,
  deps,
  link
}: {
  mode: ThemeMode;
  deps: OnboardingDeps;
  link: OnboardingLink;
}): JSX.Element {
  const { terminalCommandInstalled: installed } = deps;
  const [state, setState] = useState<boolean | null>(null);
  // On Windows the starting runtime writes the command, so its arrival is worth a second look.
  useEffect(() => {
    let current = true;
    const settle = (value: boolean): void => {
      if (current) setState(value);
    };
    installed().then(settle, () => settle(false));
    return () => {
      current = false;
    };
  }, [installed, link]);
  return (
    <>
      <StepHeading
        mode={mode}
        title={uiText("onboarding.terminal.title")}
        subtitle={uiText("onboarding.terminal.subtitle")}
      />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "412px minmax(0, 1fr)",
          gap: 20,
          alignItems: "start"
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 20, minWidth: 0 }}>
          <OnboardingList mode={mode}>
            <OnboardingRow
              mode={mode}
              leading={<PhosphorGlyph id="terminal" size={iconSizes.toolbar} />}
              title={uiText("onboarding.terminal.command")}
              detail={
                state === null
                  ? null
                  : uiText(state ? "onboarding.terminal.everywhere" : "onboarding.terminal.missing")
              }
              trailing={
                state ? (
                  <StatusChip mode={mode} label={uiText("onboarding.terminal.installed")} />
                ) : null
              }
            />
          </OnboardingList>
          {state ? <Tries mode={mode} /> : null}
        </div>
        <TerminalPicture mode={mode} />
      </div>
    </>
  );
}
