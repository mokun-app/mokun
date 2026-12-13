/**
 * Pop-up menu button — the Swift/AppKit `Picker` / `Menu` replacement for
 * native `<select>` boxes (which render as OS widgets on Linux/Windows).
 *
 * Trigger variants (measured from the Swift settings captures):
 * - `accent`: macOS 26 borderless pop-up — accent label + up/down chevrons on
 *   a ~4 % accent tint, 28 px tall (Swift `settingsPickerRow`).
 * - `bezel`: `settingsMenuRow` — glyph + 16 semibold label + chevrons on a
 *   38 px panelMuted bezel with a borderSoft stroke.
 * - `plain`: caller-supplied trigger content (combo-box chevrons, icons).
 *
 * The menu is a fixed-position layer anchored to the trigger so card/scroll
 * clipping never cuts it; it closes on outside press, Escape, scroll, or
 * resize. Keyboard: ArrowUp/Down move, Enter/Space select, Escape closes.
 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type ReactNode
} from "react";
import {
  controlSizes,
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  iconSizes,
  sizeStyle
} from "../theme/tokens.js";
import { MENU_METRICS, menuSurfaceStyle } from "./Menu.js";
import { useDismissable } from "../accessibility/use-dismissable.js";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

export interface PopupMenuOption<T extends string> {
  value: T;
  label: string;
  /** Phosphor glyph id shown before the label (bezel trigger + menu row). */
  glyph?: string;
  /** One quiet line under the label (the row grows to two lines). */
  description?: string;
  disabled?: boolean;
}

export type PopupMenuVariant = "accent" | "bezel" | "plain";

export interface PopupMenuButtonProps<T extends string> {
  mode: ThemeMode;
  ariaLabel: string;
  options: ReadonlyArray<PopupMenuOption<T>>;
  value: T | null;
  onSelect: (value: T) => void;
  variant?: PopupMenuVariant;
  disabled?: boolean;
  /** Trigger label when `value` matches no option. */
  fallbackLabel?: string;
  /** Required for `plain`; ignored otherwise. */
  trigger?: ReactNode;
  /** Horizontal menu alignment against the trigger. */
  align?: "start" | "end";
  /** A short explanation above the rows: what the choice governs. */
  heading?: string;
  title?: string;
  style?: CSSProperties;
  /** Extra trigger class (e.g. a host toolbar's hover/focus state plane). */
  className?: string;
}

interface MenuPosition {
  top: number;
  left: number;
  minWidth: number;
  align: "start" | "end";
  right: number;
}

const MENU_ROW_HEIGHT = MENU_METRICS.itemHeight;
/** Extra height of a row's description line, for the flip estimate. @provenance design */
const MENU_DESCRIPTION_HEIGHT = 16;
/** Height of the heading above the rows, for the flip estimate. @provenance design */
const MENU_HEADING_HEIGHT = 30;

/**
 * The `bezel` trigger chrome (Swift `SettingsMenuButton` field). Exported for
 * settings pickers whose list is not a menu (the catalog model picker).
 */
export function bezelTriggerStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 8, // Field height of the settings rows (Swift `SettingsControlMetrics.height`).
    height: controlSizes.textFieldHeight,
    boxSizing: "border-box",
    padding: "0 12px",
    borderRadius: radii.control,
    border: `1px solid ${withAlpha(palette.borderSoft, 0.82)}`,
    background: withAlpha(palette.chromeRaised, 0.84),
    color: palette.ink,
    ...sizeStyle("body", "medium"),
    whiteSpace: "nowrap"
  };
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

export function PopupMenuButton<T extends string>({
  mode,
  ariaLabel,
  options,
  value,
  onSelect,
  variant = "accent",
  disabled = false,
  fallbackLabel = uiText("app.ui.default"),
  trigger,
  align = "start",
  heading,
  title,
  style,
  className
}: PopupMenuButtonProps<T>): JSX.Element {
  const palette = paletteFor(mode);
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const [active, setActive] = useState(0);
  const selected = options.find((option) => option.value === value) ?? null;

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  }, []);

  const openMenu = (): void => {
    if (disabled || options.length === 0) return;
    const index = Math.max(
      0,
      options.findIndex((option) => option.value === value)
    );
    setActive(index);
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const viewportHeight = typeof window === "undefined" ? 800 : window.innerHeight;
    const described = options.filter((option) => option.description).length;
    const estimated =
      options.length * MENU_ROW_HEIGHT +
      described * MENU_DESCRIPTION_HEIGHT +
      (heading ? MENU_HEADING_HEIGHT : 0) +
      12;
    const below = rect.bottom + 4;
    const top =
      below + estimated > viewportHeight - 8 ? Math.max(8, rect.top - estimated - 4) : below;
    setPosition({
      top,
      left: rect.left,
      right: typeof window === "undefined" ? 0 : window.innerWidth - rect.right,
      minWidth: Math.max(rect.width, 160),
      align
    });
  }, [open, options, align, heading]);

  useDismissable(menuRef, {
    active: open,
    onEscape: () => close(true),
    onOutside: () => close(false),
    ignore: triggerRef,
    dismissOn: ["resize", "scroll"]
  });
  useEffect(() => {
    if (open) menuRef.current?.focus();
  }, [open, position]);

  const choose = (option: PopupMenuOption<T>): void => {
    if (option.disabled) return;
    onSelect(option.value);
    close(true);
  };

  const step = (delta: number): void => {
    if (options.length === 0) return;
    let next = active;
    for (let i = 0; i < options.length; i += 1) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) break;
    }
    setActive(next);
  };

  const label = selected?.label ?? fallbackLabel;
  const triggerStyle: CSSProperties =
    variant === "accent"
      ? {
          display: "inline-flex",
          alignItems: "center",
          gap: 16,
          height: 32,
          ...paddingBox("0", "12px", "8px"),
          borderRadius: radii.segment,
          background: withAlpha(palette.accent, 0.045),
          color: palette.accent,
          ...sizeStyle("sectionTitle"),
          whiteSpace: "nowrap"
        }
      : variant === "bezel"
        ? bezelTriggerStyle(mode)
        : { display: "inline-flex", alignItems: "center" };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={[
          variant === "plain" ? "cx-popup-trigger" : "cx-popup-trigger cx-popup-bezel",
          className
        ]
          .filter(Boolean)
          .join(" ")}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        title={title}
        onClick={() => (open ? close(false) : openMenu())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            openMenu();
          }
        }}
        style={{
          fontFamily: fontStacks.chrome,
          cursor: "default",
          opacity: disabled ? 0.5 : 1,
          ...triggerStyle,
          ...style
        }}
      >
        {variant === "plain" ? (
          trigger
        ) : (
          <>
            {variant === "bezel" && selected?.glyph ? (
              <PhosphorGlyph id={selected.glyph} size={iconSizes.control} />
            ) : null}
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>
              {label}
            </span>
            <span
              style={{
                display: "inline-flex",
                color: variant === "bezel" ? palette.inkMuted : palette.accent,
                WebkitTextStroke: "0.5px currentColor"
              }}
            >
              <PhosphorGlyph id="caret-up-down" size={variant === "bezel" ? 10 : 11} />
            </span>
          </>
        )}
      </button>
      {open && position ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={ariaLabel}
          tabIndex={-1}
          className="cx-pop-in"
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              step(1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              step(-1);
            } else if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              const option = options[active];
              if (option) choose(option);
            } else if (event.key === "Tab") {
              close(false);
            }
          }}
          style={{
            position: "fixed",
            top: position.top,
            ...(position.align === "end" ? { right: position.right } : { left: position.left }),
            ...menuSurfaceStyle(mode),
            minWidth: Math.max(position.minWidth, MENU_METRICS.minWidth),
            maxWidth: 520,
            maxHeight: "min(420px, 70vh)",
            overflowY: "auto",
            zIndex: layers.menu,
            fontFamily: fontStacks.chrome
          }}
        >
          {heading ? <MenuHeading mode={mode} text={heading} /> : null}
          {options.map((option, index) => (
            <MenuOptionRow
              key={option.value}
              mode={mode}
              option={option}
              checked={option.value === value}
              highlighted={index === active && !option.disabled}
              onHover={() => setActive(index)}
              onChoose={() => choose(option)}
            />
          ))}
        </div>
      ) : null}
    </>
  );
}
