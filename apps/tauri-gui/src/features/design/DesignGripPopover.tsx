/** A grip of the selection bar (and of the panel's element sections) that opens a popover under or over it. */

import { useState, type JSX, type ReactNode } from "react";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { ComposerPopoverAnchor } from "../chat/ComposerPopover.js";

/**
 * Width of the popovers the bar opens (color, box fields, comment, alt text).
 * @provenance design
 */
export const BAR_POPOVER_WIDTH = 300;

/**
 * The color popover scrolls past this height.
 * @provenance design
 */
const COLOR_POPOVER_MAX_HEIGHT = 360;

export type PopoverSide = "top" | "bottom";

export function GripPopover(props: {
  mode: ThemeMode;
  side: PopoverSide;
  label: string;
  trigger: (open: boolean, toggle: () => void) => ReactNode;
  /** The content; a function gets the popover's close (a field that saves on Enter closes it). */
  children: ReactNode | ((close: () => void) => ReactNode);
}): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <ComposerPopoverAnchor
      mode={props.mode}
      open={open}
      onClose={() => setOpen(false)}
      label={props.label}
      role="dialog"
      width={BAR_POPOVER_WIDTH}
      side={props.side}
      align="center"
      trigger={props.trigger(open, () => setOpen(!open))}
    >
      <div style={{ padding: 12, maxHeight: COLOR_POPOVER_MAX_HEIGHT, overflowY: "auto" }}>
        {typeof props.children === "function"
          ? props.children(() => setOpen(false))
          : props.children}
      </div>
    </ComposerPopoverAnchor>
  );
}
