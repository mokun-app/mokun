/**
 * The palette's key legend: real keycaps. The slot after Scope is reserved
 * even when empty (no layout jump) and names the key that belongs to the
 * selected row — Archive on a live chat, Run on an automation. Purely visual:
 * the keys work from the field and the rows carry their own labels.
 */

import type { JSX, ReactNode } from "react";
import { keyCapLabel, shortcutLabel } from "../../application/app-menu-model.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { uiText } from "../../i18n/ui-text.js";
import { ModalDivider } from "../../ui/primitives/Dialog.js";
import { Keycap } from "../../ui/primitives/Keycap.js";
import { archiveShortcutLabel } from "./search-palette-model.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";

export type FooterSlot = "archive" | "run" | null;

/** Width kept for the slot's longest legend (px). @provenance design */
const SLOT_WIDTH = 150;

function Hint(props: { mode: ThemeMode; keys: string[]; children: ReactNode }): JSX.Element {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <span style={{ display: "inline-flex", gap: 2 }}>
        {props.keys.map((key) => (
          <Keycap key={key} mode={props.mode} decorative>
            {key}
          </Keycap>
        ))}
      </span>
      {props.children}
    </span>
  );
}

export function SearchFooter(props: {
  mode: ThemeMode;
  platform: DesktopPlatform;
  slot: FooterSlot;
  /** A scope control exists: only then Tab does something. */
  scopeSwitch: boolean;
}): JSX.Element {
  const { mode, platform, slot } = props;
  const chord = (key: string): string => shortcutLabel({ key, mods: ["mod"] }, platform);
  return (
    <>
      <ModalDivider mode={mode} />
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          padding: "8px 16px",
          ...sizeStyle("caption"),
          color: paletteFor(mode).inkMuted,
          flexShrink: 0
        }}
      >
        <Hint mode={mode} keys={["↑", "↓"]}>
          {uiText("nav.search.footer.navigate")}
        </Hint>
        <Hint mode={mode} keys={[keyCapLabel("enter", platform)]}>
          {uiText("nav.search.footer.open")}
        </Hint>
        {props.scopeSwitch ? (
          <Hint mode={mode} keys={[keyCapLabel("tab", platform)]}>
            {uiText("nav.search.footer.scope")}
          </Hint>
        ) : null}
        <span style={{ width: SLOT_WIDTH, flexShrink: 0 }}>
          {slot === "archive" ? (
            <Hint mode={mode} keys={[archiveShortcutLabel(platform)]}>
              {uiText("nav.search.footer.archive")}
            </Hint>
          ) : slot === "run" ? (
            <Hint mode={mode} keys={[chord(keyCapLabel("enter", platform))]}>
              {uiText("nav.search.footer.run")}
            </Hint>
          ) : null}
        </span>
        <span style={{ marginInlineStart: "auto" }}>
          <Hint mode={mode} keys={[keyCapLabel("esc", platform)]}>
            {uiText("nav.search.footer.close")}
          </Hint>
        </span>
      </div>
    </>
  );
}
