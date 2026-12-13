/**
 * The start page's composer card (Claude Design): the brief, the files sent
 * with it, and one row of quiet controls — attach (+), the design-system
 * chip, the model chip and the send button. The card only collects; the
 * overview owns the choices and the runtime creates the project.
 */

import { Spinner } from "../../ui/primitives/Spinner.js";
import type { DragEvent, JSX, ReactNode, Ref } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  typeScale,
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  tileSizes,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { DesignChoiceChip } from "./DesignChoiceChip.js";
import type { BriefFile } from "./DesignOverview.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignComposerCard(props: {
  mode: ThemeMode;
  brief: string;
  onBrief: (brief: string) => void;
  placeholder: string;
  files: BriefFile[];
  onRemoveFile: (grantId: string) => void;
  /** Native picker for screenshots and documents; absent without a desktop bridge. */
  onPickFiles?: (() => void) | undefined;
  /** The design-system chip. */
  system: ReactNode;
  /** The folder the design is created in (a removable chip); absent = none. */
  scope?: ReactNode;
  /** The composer's model picker (the chat's own, `main` role). */
  model?: ReactNode;
  canCreate: boolean;
  creating: boolean;
  onCreate: () => void;
  error: string | null;
  /** A file drop onto the card (native grants): the hover state and the handlers. */
  drop?: {
    ref: Ref<HTMLElement>;
    dragActive: boolean;
    handlers: {
      onDragEnter: (event: DragEvent<HTMLElement>) => void;
      onDragOver: (event: DragEvent<HTMLElement>) => void;
      onDragLeave: (event: DragEvent<HTMLElement>) => void;
      onDrop: (event: DragEvent<HTMLElement>) => void;
    };
  };
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const sendTitle = props.creating
    ? uiText("design.composer.creating")
    : props.canCreate
      ? uiText("design.composer.createReturn")
      : props.brief.trim()
        ? uiText("design.composer.pickTypeFirst")
        : uiText("design.composer.describeFirst");
  return (
    <section
      ref={props.drop?.ref}
      aria-label={uiText("design.composer.newDesign")}
      {...props.drop?.handlers}
      style={{
        display: "grid",
        gap: 10,
        padding: "14px 14px 12px",
        borderRadius: radii.emptyCard,
        background: palette.panelBackground,
        border: `1px solid ${props.drop?.dragActive ? withAlpha(palette.accentFill, 0.7) : withAlpha(palette.borderSoft, 0.85)}`,
        // Ink is light in dark mode: a dark shadow there, never a glow.
        boxShadow:
          mode === "dark"
            ? `0 10px 30px ${withAlpha(palette.shadowInk, 0.32)}`
            : `0 10px 30px ${withAlpha(palette.ink, 0.06)}`
      }}
    >
      <textarea
        aria-label={uiText("design.composer.brief")}
        placeholder={props.placeholder}
        value={props.brief}
        rows={3}
        onChange={(event) => props.onBrief(event.target.value)}
        onKeyDown={(event) => {
          // Return sends, Shift+Return breaks the line (an IME composition keeps its Return).
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (props.canCreate) props.onCreate();
        }}
        style={{
          resize: "vertical",
          minHeight: 64,
          border: 0,
          background: "transparent",
          color: palette.ink,
          fontFamily: fontStacks.chrome,
          fontSize: typeScale.chatBase,
          lineHeight: 1.5
        }}
      />
      {props.drop?.dragActive ? (
        <span role="status" style={{ ...sizeStyle("caption", "semibold"), color: palette.accent }}>
          {uiText("design.composer.dropHint")}
        </span>
      ) : null}
      <BriefFileChips mode={mode} files={props.files} onRemove={props.onRemoveFile} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {props.onPickFiles ? (
          <ToolbarButton
            mode={mode}
            label={uiText("design.composer.addFiles")}
            glyph="plus"
            size={tileSizes.xl}
            glyphSize={iconSizes.title}
            onClick={props.onPickFiles}
            style={{
              borderRadius: radii.control,
              border: `1px solid ${withAlpha(palette.borderSoft, 0.85)}`
            }}
          />
        ) : null}
        {props.system}
        {props.scope}
        <span style={{ flex: 1 }} />
        {props.error ? (
          <span
            role="alert"
            style={{ ...sizeStyle("caption"), color: palette.danger, maxWidth: 260 }}
          >
            {props.error}
          </span>
        ) : null}
        {props.model}
        <CreateButton
          mode={mode}
          title={sendTitle}
          canCreate={props.canCreate}
          creating={props.creating}
          onCreate={props.onCreate}
        />
      </div>
    </section>
  );
}

function BriefFileChips(props: {
  mode: ThemeMode;
  files: BriefFile[];
  onRemove: (grantId: string) => void;
}): JSX.Element | null {
  if (props.files.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={uiText("design.composer.files")}
      style={{ display: "flex", flexWrap: "wrap", gap: 6 }}
    >
      {props.files.map((file) => (
        <DesignChoiceChip
          key={file.grantId}
          mode={props.mode}
          role="none"
          selected={false}
          title={file.name}
          onRemove={() => props.onRemove(file.grantId)}
          removeLabel={uiText("design.common.removeItem", { name: file.name })}
        >
          <PhosphorGlyph id="paperclip" size={iconSizes.tiny} />
          {file.name}
        </DesignChoiceChip>
      ))}
    </div>
  );
}

function CreateButton(props: {
  mode: ThemeMode;
  title: string;
  canCreate: boolean;
  creating: boolean;
  onCreate: () => void;
}): JSX.Element {
  return (
    <Button
      mode={props.mode}
      variant="primary"
      iconOnly
      size="large"
      aria-label={uiText("design.composer.create")}
      title={props.title}
      disabled={!props.canCreate}
      onClick={() => {
        if (props.canCreate) props.onCreate();
      }}
      style={{
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center"
      }}
    >
      {props.creating ? (
        <Spinner size="small" label={uiText("design.composer.creatingStatus")} tone="inherit" />
      ) : (
        <PhosphorGlyph id="arrow-up" size={iconSizes.toolbar} />
      )}
    </Button>
  );
}
