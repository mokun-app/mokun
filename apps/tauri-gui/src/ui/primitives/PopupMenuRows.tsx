/** The rows of a `PopupMenuButton` menu: an optional explanation, group headings and the choices. */

import { Fragment, type JSX } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../theme/tokens.js";
import { MENU_METRICS } from "./Menu.js";

export interface PopupMenuOption<T extends string> {
  value: T;
  label: string;
  /** Phosphor glyph id shown before the label (bezel trigger + menu row). */
  glyph?: string;
  /** One quiet line under the label (the row grows to two lines). */
  description?: string;
  /** Heading above the first of the neighbouring rows that share it. */
  group?: string;
  disabled?: boolean;
}

const MENU_ROW_HEIGHT = MENU_METRICS.itemHeight;
/** Extra height of a row's description line, for the flip estimate. @provenance design */
const MENU_DESCRIPTION_HEIGHT = 16;
/** Height of the heading above the rows, for the flip estimate. @provenance design */
const MENU_HEADING_HEIGHT = 30;

/** For the flip above the trigger, before the menu is measured. */
export function estimatedMenuHeight<T extends string>(
  options: ReadonlyArray<PopupMenuOption<T>>,
  heading: boolean
): number {
  const described = options.filter((option) => option.description).length;
  const headings =
    options.filter((_, index) => startsGroup(options, index)).length + (heading ? 1 : 0);
  return (
    options.length * MENU_ROW_HEIGHT +
    described * MENU_DESCRIPTION_HEIGHT +
    headings * MENU_HEADING_HEIGHT +
    12
  );
}

function MenuHeading({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <div
      style={{
        padding: `4px ${MENU_METRICS.itemInsetX}px 6px 8px`,
        color: paletteFor(mode).inkMuted,
        whiteSpace: "normal",
        ...sizeStyle("caption")
      }}
    >
      {text}
    </div>
  );
}

function MenuGroupLabel({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <div
      role="presentation"
      style={{
        padding: `8px ${MENU_METRICS.itemInsetX}px 2px 8px`,
        color: paletteFor(mode).ink,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        ...sizeStyle("bodySmall", "semibold")
      }}
    >
      {text}
    </div>
  );
}

function startsGroup<T extends string>(
  options: ReadonlyArray<PopupMenuOption<T>>,
  index: number
): boolean {
  const group = options[index]?.group;
  return group !== undefined && group !== options[index - 1]?.group;
}

function MenuOptionRow<T extends string>({
  mode,
  option,
  checked,
  highlighted,
  onHover,
  onChoose
}: {
  mode: ThemeMode;
  option: PopupMenuOption<T>;
  checked: boolean;
  highlighted: boolean;
  onHover: () => void;
  onChoose: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="menuitemradio"
      aria-checked={checked}
      aria-label={option.group ? `${option.group}: ${option.label}` : undefined}
      aria-disabled={option.disabled || undefined}
      onMouseEnter={onHover}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onChoose}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        minHeight: MENU_ROW_HEIGHT,
        padding: option.description
          ? `4px ${MENU_METRICS.itemInsetX}px 4px 8px`
          : `0 ${MENU_METRICS.itemInsetX}px 0 8px`,
        borderRadius: MENU_METRICS.itemRadius,
        ...sizeStyle("body"),
        whiteSpace: "nowrap",
        cursor: "default",
        color: option.disabled ? palette.inkMuted : highlighted ? palette.onAccent : palette.ink,
        background: highlighted ? palette.accentFill : "transparent"
      }}
    >
      <span style={{ width: 14, display: "inline-flex", justifyContent: "center" }}>
        {checked ? (
          <PhosphorGlyph id="check" size={iconSizes.caption} />
        ) : option.glyph ? (
          <PhosphorGlyph id={option.glyph} size={iconSizes.caption} />
        ) : null}
      </span>
      <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{option.label}</span>
        {option.description ? (
          <span
            style={{
              ...sizeStyle("caption"),
              whiteSpace: "normal",
              color: highlighted ? palette.onAccent : palette.inkMuted
            }}
          >
            {option.description}
          </span>
        ) : null}
      </span>
    </div>
  );
}

export function PopupMenuRows<T extends string>({
  mode,
  heading,
  options,
  value,
  active,
  onHover,
  onChoose
}: {
  mode: ThemeMode;
  heading?: string | undefined;
  options: ReadonlyArray<PopupMenuOption<T>>;
  value: T | null;
  /** The row the keyboard or the pointer is on. */
  active: number;
  onHover: (index: number) => void;
  onChoose: (option: PopupMenuOption<T>) => void;
}): JSX.Element {
  return (
    <>
      {heading ? <MenuHeading mode={mode} text={heading} /> : null}
      {options.map((option, index) => (
        <Fragment key={option.value}>
          {startsGroup(options, index) ? (
            <MenuGroupLabel mode={mode} text={option.group ?? ""} />
          ) : null}
          <MenuOptionRow
            mode={mode}
            option={option}
            checked={option.value === value}
            highlighted={index === active && !option.disabled}
            onHover={() => onHover(index)}
            onChoose={() => onChoose(option)}
          />
        </Fragment>
      ))}
    </>
  );
}
