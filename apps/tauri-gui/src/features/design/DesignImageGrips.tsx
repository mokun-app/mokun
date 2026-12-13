/**
 * The controls of a picked image, in the selection bar and in the panel's Image section: Replace (the
 * picture the user chooses), the fit of the picture in its box, and its alt text. The fit is a style edit
 * of the edit session (it previews and saves like any other); Replace and the alt text are writes of
 * their own (`app/use-design-image-controls.ts`).
 */

import { useRef, useState, type JSX, type KeyboardEvent } from "react";
import type { DesignEdit } from "../../app/use-design-edit.js";
import type { DesignImageControls } from "../../app/use-design-image-controls.js";
import { IMAGE_FILE_ACCEPT } from "../../app/design-image-edit.js";
import { IMAGE_FITS } from "../../domain/design-edit-view.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { TextField } from "../../ui/primitives/TextField.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { iconSizes, tileSizes, type ThemeMode } from "../../ui/theme/tokens.js";
import { GripPopover, type PopoverSide } from "./DesignGripPopover.js";

/** Replace: icon and word; opens the file picker, which offers the web pictures only. */
function ReplaceButton(props: { mode: ThemeMode; image: DesignImageControls }): JSX.Element {
  const input = useRef<HTMLInputElement>(null);
  const label = uiText("designRefine.image.replace");
  return (
    <>
      <ToolbarButton
        mode={props.mode}
        size={tileSizes.sm}
        glyph="image"
        label={label}
        text={label}
        disabled={props.image.busy}
        onClick={() => input.current?.click()}
      />
      <input
        ref={input}
        type="file"
        accept={IMAGE_FILE_ACCEPT}
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          // The same file chosen twice still counts as a choice.
          event.target.value = "";
          if (file) props.image.replace(file);
        }}
      />
    </>
  );
}

/** "Fill" covers the box, "Fit" shows the whole picture; the current one is marked. */
function FitMenu(props: { mode: ThemeMode; edit: DesignEdit }): JSX.Element {
  const { edit } = props;
  const current = edit.styleValue("object-fit") || edit.target?.image?.objectFit;
  const label = uiText("designRefine.image.fit");
  return (
    <PopupMenuButton
      mode={props.mode}
      variant="plain"
      ariaLabel={label}
      title={label}
      value={Object.values(IMAGE_FITS).find((fit) => fit === current) ?? null}
      onSelect={(value) => edit.setStyle("object-fit", value)}
      options={[
        { value: IMAGE_FITS.fill, label: uiText("designRefine.image.fill"), glyph: "arrows-out" },
        { value: IMAGE_FITS.fit, label: uiText("designRefine.image.contain"), glyph: "arrows-in" }
      ]}
      trigger={<PhosphorGlyph id="arrows-out" size={iconSizes.toolbar} />}
      className="cx-chrome-btn"
      style={{
        width: tileSizes.sm,
        height: tileSizes.sm,
        justifyContent: "center",
        border: "none"
      }}
    />
  );
}

/** The alt text field: Enter saves it (an empty text marks the picture decorative) and closes the popover. */
function AltField(props: {
  mode: ThemeMode;
  alt: string;
  save: (text: string) => void;
  close: () => void;
}): JSX.Element {
  const [text, setText] = useState(props.alt);
  const label = uiText("designRefine.image.altField");
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing || event.key !== "Enter") return;
    event.preventDefault();
    props.save(text.trim());
    props.close();
  };
  return (
    <TextField
      mode={props.mode}
      size="compact"
      autoFocus
      aria-label={label}
      placeholder={label}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}

function AltTextButton(props: {
  mode: ThemeMode;
  alt: string;
  save: (text: string) => void;
  side: PopoverSide;
}): JSX.Element {
  const label = uiText("designRefine.image.alt");
  return (
    <GripPopover
      mode={props.mode}
      side={props.side}
      label={label}
      trigger={(open, toggle) => (
        <ToolbarButton
          mode={props.mode}
          size={tileSizes.sm}
          glyph="article"
          label={label}
          pressed={open}
          aria-haspopup="dialog"
          aria-expanded={open}
          data-popover-trigger=""
          onClick={toggle}
        />
      )}
    >
      {(close) => <AltField mode={props.mode} alt={props.alt} save={props.save} close={close} />}
    </GripPopover>
  );
}

/**
 * Replace, fit, alt text: the three controls of an image, in a row. A surface that cannot write the
 * page's markup (`image` absent: the Canvas) keeps the fit, which is a style edit.
 */
export function DesignImageGrips(props: {
  mode: ThemeMode;
  edit: DesignEdit;
  image: DesignImageControls | undefined;
  side: PopoverSide;
}): JSX.Element {
  const { mode, edit, image } = props;
  return (
    <>
      {image ? <ReplaceButton mode={mode} image={image} /> : null}
      <FitMenu mode={mode} edit={edit} />
      {image ? (
        <AltTextButton
          // The field starts from the alt text the page has; a written one is the new start.
          key={edit.target?.image?.alt ?? ""}
          mode={mode}
          alt={edit.target?.image?.alt ?? ""}
          save={image.setAlt}
          side={props.side}
        />
      ) : null}
    </>
  );
}
