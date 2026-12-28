/** The terminal client in a terminal window, drawn. Dark in both themes and English, as the client itself is. */

import type { JSX, ReactNode } from "react";
import {
  elevation,
  fontStacks,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import wordmarkUrl from "./wordmark.svg";

/** What the client prints, which has no other language. */
const SCREEN = {
  folder: "checkout-api",
  greeting: "Monday! Fresh slate, fresh energy.",
  prompt: "Describe what to build, fix or explain",
  permission: "Accept edits",
  model: "harbor-35b-a3b",
  provider: "LM Studio",
  place: "~/checkout-api:main"
};

const KEYS = [
  ["ctrl+s", "chats"],
  ["ctrl+t", "settings"],
  ["ctrl+p", "commands"]
] as const;

export function TerminalPicture({ mode }: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor("dark");
  const strong = (text: ReactNode): JSX.Element => (
    <span style={{ color: palette.ink }}>{text}</span>
  );
  return (
    <div
      aria-hidden="true"
      style={{
        borderRadius: radii.card,
        overflow: "hidden",
        background: palette.windowBackground,
        boxShadow: `0 0 0 1px ${paletteFor(mode).borderSoft}, ${elevation("raised")}`,
        color: palette.inkSecondary,
        whiteSpace: "nowrap",
        ...sizeStyle("badge"),
        fontFamily: fontStacks.mono
      }}
    >
      <div
        style={{
          height: 32,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: palette.panelMuted
        }}
      >
        {SCREEN.folder}
      </div>
      <div
        style={{
          height: 316,
          boxSizing: "border-box",
          padding: "32px 20px 12px",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16
        }}
      >
        <img src={wordmarkUrl} alt="" width={196} height={53} style={{ display: "block" }} />
        {strong(SCREEN.greeting)}
        <div
          style={{
            alignSelf: "stretch",
            display: "flex",
            flexDirection: "column",
            gap: 12,
            padding: "12px 14px",
            background: palette.panelMuted,
            borderLeft: `2px solid ${palette.accentFill}`
          }}
        >
          <span>{SCREEN.prompt}</span>
          <span>
            <span
              style={{
                padding: "1px 6px",
                background: palette.accentFill,
                color: palette.onAccent
              }}
            >
              {SCREEN.permission}
            </span>{" "}
            {strong(SCREEN.model)} {SCREEN.provider}
          </span>
        </div>
        <span style={{ display: "flex", gap: 14 }}>
          {KEYS.map(([key, what]) => (
            <span key={key}>
              {strong(key)} {what}
            </span>
          ))}
        </span>
        <span style={{ marginTop: "auto", alignSelf: "flex-start" }}>{SCREEN.place}</span>
      </div>
    </div>
  );
}
