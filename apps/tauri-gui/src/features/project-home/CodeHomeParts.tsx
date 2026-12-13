/**
 * What a code workspace's home says where it has no project record to read (Swift
 * `CodeWorkspaceStartNotice`, the instruction file of `CodeHomeKnowledgeTab`): a workspace without a
 * runtime and the file Mokun reads its instructions from.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { HomeCard } from "./ProjectHomeParts.js";

/** A pane of a workspace whose runtime is not attached: asleep with "Start", or on its way. */
export function CodeStartNotice(props: {
  mode: ThemeMode;
  name: string;
  /** Its runtime is being attached: nothing to start. */
  opening: boolean;
  onStart: () => void;
}): JSX.Element {
  const { mode, name } = props;
  const palette = paletteFor(mode);
  return (
    <HomeCard mode={mode} padding={32}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 16,
          textAlign: "center"
        }}
      >
        <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkSecondary }}>
          {uiText(props.opening ? "projectHome.code.opening" : "projectHome.code.startHint", {
            name
          })}
        </p>
        {props.opening ? (
          <Spinner />
        ) : (
          <Button mode={mode} variant="primary" onClick={props.onStart}>
            {uiText("projectHome.code.start")}
          </Button>
        )}
      </div>
    </HomeCard>
  );
}

/** The Knowledge tab's Instructions: the file Mokun found with the start of its text, or where it looks. */
export function CodeInstructionsSection(props: {
  mode: ThemeMode;
  file: string | undefined;
  excerpt: { text: string; isCut: boolean } | null;
  onOpen: () => void;
  /** Absent while no runtime can create the file. */
  onCreate: (() => void) | undefined;
}): JSX.Element {
  const { mode, file, excerpt } = props;
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "0 4px" }}>
      {file ? (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{ flex: 1, minWidth: 0, ...sizeStyle("body", "semibold"), color: palette.ink }}
            >
              {file}
            </span>
            <Button mode={mode} size="compact" onClick={props.onOpen}>
              {uiText("projectHome.code.openInEditor")}
            </Button>
          </div>
          {excerpt && excerpt.text.trim().length > 0 ? (
            <HomeCard mode={mode} padding={14}>
              <p
                style={{
                  margin: 0,
                  ...sizeStyle("body"),
                  color: palette.inkSecondary,
                  whiteSpace: "pre-wrap",
                  overflowWrap: "anywhere",
                  userSelect: "text"
                }}
              >
                {excerpt.isCut ? `${excerpt.text}\n…` : excerpt.text}
              </p>
            </HomeCard>
          ) : null}
        </>
      ) : (
        <>
          <p style={{ margin: 0, ...sizeStyle("body"), color: palette.inkSecondary }}>
            {uiText("projectHome.code.instructionsHint")}
          </p>
          {props.onCreate ? (
            <div>
              <Button mode={mode} size="compact" onClick={props.onCreate}>
                {uiText("projectHome.addInstructions")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
