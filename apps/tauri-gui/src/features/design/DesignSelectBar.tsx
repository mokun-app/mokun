/**
 * The selection bar of the Design tab: one compact bar over the preview, above the picked element
 * (below it when there is no room), that follows the element while the page scrolls or resizes. From
 * left to right: the grips of the element's kind (`DesignSelectGrips`), the sentence field that
 * changes the element now (Mokun's accent), and Comment, which only notes. A text that is picked
 * and not being typed into says how to type, quietly, under the bar. Changes apply on their own
 * (`app/use-design-edit.ts`); there is nothing to confirm.
 */

import { useState, type CSSProperties, type JSX } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import type { DesignImageControls } from "../../app/use-design-image-controls.js";
import type { DesignSelection } from "../../app/use-design-select.js";
import { plainElementLabel } from "../../domain/design-element-name.js";
import { designElementKind } from "../../domain/design-edit-view.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { menuSurfaceStyle } from "../../ui/primitives/Menu.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { useElementSize } from "../../ui/primitives/use-element-width.js";
import {
  elevation,
  layers,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ComposerPopoverAnchor } from "../chat/ComposerPopover.js";
import { DesignCommentComposer } from "./DesignCommentComposer.js";
import { DesignQuickEditField, type QuickEditRun } from "./DesignQuickEdit.js";
import { BAR_POPOVER_WIDTH } from "./DesignGripPopover.js";
import { DesignSelectGrips } from "./DesignSelectGrips.js";
import { selectBarPosition, type SelectBarPlacement } from "./design-select-bar-position.js";

/**
 * The bar's size before it is measured (first paint, tests).
 * @provenance design
 */
const BAR_FALLBACK_SIZE = { width: 420, height: 40 };

/**
 * Space between the bar and the hint under it.
 * @provenance design
 */
const HINT_GAP = 4;

export interface DesignSelectBarProps {
  mode: ThemeMode;
  placement: SelectBarPlacement;
  selection: DesignSelection;
  edit: DesignEdit;
  /** Notes a pin on the element; `error` is the last refusal. */
  comment: { add: (text: string) => Promise<boolean>; error: string | null };
  quickEdit: QuickEditRun;
  /** What an image can be changed by besides its style (replace, alt text); absent: only its fit. */
  image?: DesignImageControls | undefined;
  /** Mokun is changing this element: the bar waits (it stays mounted, so a sentence being written is kept). */
  hidden?: boolean | undefined;
  /** The comment popover opens with the bar (the comment tool picked). */
  commentOpen?: boolean | undefined;
  onClose: () => void;
}

function CommentButton(props: DesignSelectBarProps & { side: "top" | "bottom" }): JSX.Element {
  const { mode } = props;
  const [open, setOpen] = useState(props.commentOpen === true);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const face = uiAction("design.mode.comment");
  const submit = (): void => {
    if (!text.trim() || busy) return;
    setBusy(true);
    void props.comment
      .add(text)
      .then((saved) => {
        if (saved) props.onClose();
      })
      .finally(() => setBusy(false));
  };
  return (
    <ComposerPopoverAnchor
      mode={mode}
      open={open}
      onClose={() => setOpen(false)}
      label={face.label}
      role="dialog"
      width={BAR_POPOVER_WIDTH}
      side={props.side}
      align="end"
      trigger={
        <ToolbarButton
          mode={mode}
          size={tileSizes.sm}
          glyph={face.glyph}
          label={face.label}
          text={face.label}
          pressed={open}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-popover-trigger=""
          onClick={() => setOpen(!open)}
        />
      }
    >
      <div style={{ padding: 12 }}>
        <DesignCommentComposer
          mode={mode}
          text={text}
          onText={setText}
          onNote={submit}
          busy={busy}
          error={props.comment.error}
        />
      </div>
    </ComposerPopoverAnchor>
  );
}

export function selectBarStyle(
  mode: ThemeMode,
  position: { left: number; top: number },
  hidden = false
): CSSProperties {
  return {
    ...(hidden ? { visibility: "hidden", pointerEvents: "none" } : null),
    ...menuSurfaceStyle(mode),
    position: "absolute",
    left: position.left,
    top: position.top,
    boxSizing: "border-box",
    padding: 4,
    display: "flex",
    alignItems: "center",
    gap: 4,
    width: "max-content",
    maxWidth: "100%",
    borderRadius: radii.card,
    boxShadow: elevation("overlay"),
    zIndex: layers.raised
  };
}

/** The quiet line under the bar of a text that is picked and not being typed into. */
function TypingHint(props: { mode: ThemeMode }): JSX.Element {
  return (
    <span
      role="note"
      style={{
        position: "absolute",
        top: `calc(100% + ${HINT_GAP}px)`,
        insetInlineStart: 0,
        whiteSpace: "nowrap",
        pointerEvents: "none",
        color: paletteFor(props.mode).inkMuted,
        ...sizeStyle("caption")
      }}
    >
      {uiText("design.select.editTextHint")}
    </span>
  );
}

export function DesignSelectBar(props: DesignSelectBarProps): JSX.Element {
  const { mode, edit, selection } = props;
  const [barRef, measured] = useElementSize<HTMLDivElement>();
  const position = selectBarPosition({ ...props.placement, bar: measured ?? BAR_FALLBACK_SIZE });
  const side = position.side === "above" ? "top" : "bottom";
  const kind = edit.target ? designElementKind(edit.target) : null;
  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label={uiText("design.select.label", {
        label: plainElementLabel(selection.target.anchor.label)
      })}
      className="cx-fade-in"
      style={selectBarStyle(mode, position, props.hidden)}
    >
      {kind ? (
        <DesignSelectGrips mode={mode} edit={edit} kind={kind} side={side} image={props.image} />
      ) : null}
      <DesignQuickEditField mode={mode} run={props.quickEdit} accent />
      <CommentButton {...props} side={side} />
      {kind === "text" && !edit.typing ? <TypingHint mode={mode} /> : null}
    </div>
  );
}
