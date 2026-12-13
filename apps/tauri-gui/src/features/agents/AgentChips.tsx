/**
 * The editor's one chip: a removable value (a tool, a chosen skill, "All
 * websites") or a dashed add / clear action, both on the same type step.
 */

import type { JSX, ReactNode, Ref } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Chip, chipStyle } from "../../ui/primitives/Chip.js";
import { iconSizes, opacity, paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";

/** The dashed add / clear action next to the chips: the chip's size and type, an outline instead of a fill. */
export const agentChipStyle = (mode: ThemeMode) =>
  ({
    ...chipStyle(mode),
    borderStyle: "dashed",
    borderColor: paletteFor(mode).border,
    background: "transparent",
    cursor: "default"
  }) as const;

/** The dashed chip that adds or offers one thing: "+ Add skill", "+ Folder", "+ All websites". */
export function AddChip({
  mode,
  children,
  label,
  title,
  disabled = false,
  expanded,
  ref,
  onClick
}: {
  mode: ThemeMode;
  children: ReactNode;
  /** Accessible name when it says more than the visible text. */
  label?: string;
  title?: string;
  disabled?: boolean;
  /** The chip opens something: whether it is open. */
  expanded?: boolean;
  ref?: Ref<HTMLButtonElement>;
  onClick: () => void;
}): JSX.Element {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      title={title}
      disabled={disabled}
      onClick={onClick}
      style={{
        ...agentChipStyle(mode),
        cursor: "default",
        opacity: disabled ? opacity.dimmed : 1
      }}
    >
      <PhosphorGlyph id="plus" size={iconSizes.tiny} />
      {children}
    </button>
  );
}

/** A removable value; without `onRemove` (a locked agent) it is plain text in the chip shape. */
export function AgentChip({
  mode,
  children,
  removeLabel,
  onRemove
}: {
  mode: ThemeMode;
  children: ReactNode;
  removeLabel: string;
  onRemove?: (() => void) | undefined;
}): JSX.Element {
  return (
    <Chip mode={mode} removeLabel={removeLabel} {...(onRemove ? { onRemove } : {})}>
      {children}
    </Chip>
  );
}
