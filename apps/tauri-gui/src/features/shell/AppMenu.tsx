/**
 * In-window application menu for frameless Windows/Linux windows (macOS keeps
 * the native menu bar from `desktop.rs`). Same commands as Swift
 * `MokunMenuCommands` via `app-menu-model.ts`: one titlebar button opens every
 * section stacked in the shared `MenuList` chrome (Swift NSMenu look), the
 * pattern of other custom-titlebar apps. F10 toggles it on both platforms;
 * on Windows Alt pressed alone does too.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import {
  shortcutLabel,
  type AppCommand,
  type AppMenuSection
} from "../../application/app-menu-model.js";
import { useDismissable } from "../../ui/accessibility/use-dismissable.js";
import { MenuList, animateEntrance, type MenuEntry } from "../../ui/primitives/Menu.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, type ThemeMode, radii, layers, iconSizes } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface AppMenuProps {
  mode: ThemeMode;
  platform: DesktopPlatform;
  sections: AppMenuSection[];
  onCommand: (command: AppCommand) => void;
}

export function menuEntriesFor(
  section: AppMenuSection,
  platform: DesktopPlatform,
  onCommand: (command: AppCommand) => void
): MenuEntry[] {
  return section.entries.map((entry) =>
    entry.kind === "separator"
      ? entry
      : {
          kind: "item" as const,
          id: `${section.id}-${entry.command}`,
          label: entry.label,
          shortcut: entry.shortcut ? shortcutLabel(entry.shortcut, platform) : undefined,
          disabled: !entry.enabled,
          onSelect: () => onCommand(entry.command)
        }
  );
}

export function AppMenu(props: AppMenuProps): JSX.Element | null {
  return props.platform === "macos" ? null : <AppMenuButton {...props} />;
}

function Dropdown({
  children,
  align
}: {
  children: JSX.Element;
  align: "left" | "right";
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    animateEntrance(ref.current, align === "right" ? "100% 0" : "0 0", 130);
  }, [align]);
  return (
    <div
      ref={ref}
      style={{
        position: "absolute",
        top: "calc(100% + 4px)",
        [align]: 0,
        zIndex: layers.menu
      }}
    >
      {children}
    </div>
  );
}

function AppMenuButton({ mode, platform, sections, onCommand }: AppMenuProps): JSX.Element {
  const palette = paletteFor(mode);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const [open, setOpen] = useState<"mouse" | "keyboard" | null>(null);
  useDismissable(rootRef, {
    active: open !== null,
    onEscape: () => setOpen(null),
    onOutside: () => setOpen(null),
    dismissOn: ["blur", "resize"]
  });
  // Closing unmounts the focused list; unless an item handed focus back to the
  // prior element, it returns to the button.
  useEffect(() => {
    const active = document.activeElement;
    if (open === null && wasOpen.current && (!active || active === document.body)) {
      buttonRef.current?.focus({ preventScroll: true });
    }
    wasOpen.current = open !== null;
  }, [open]);
  useEffect(() => {
    let altAlone = false;
    const toggle = (): void => setOpen((current) => (current ? null : "keyboard"));
    const onKeyDown = (event: KeyboardEvent): void => {
      altAlone = platform === "windows" && event.key === "Alt" && !event.repeat;
      if (event.key === "F10" && !event.shiftKey) {
        event.preventDefault();
        toggle();
      }
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== "Alt" || !altAlone) return;
      altAlone = false;
      event.preventDefault();
      toggle();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
    };
  }, [platform]);
  const entries: MenuEntry[] = sections.flatMap((section, index) => [
    ...(index > 0 ? [{ kind: "separator" as const, id: `sep-${section.id}` }] : []),
    { kind: "header" as const, id: `head-${section.id}`, label: section.label },
    ...menuEntriesFor(section, platform, onCommand).filter((entry) => entry.kind !== "separator")
  ]);
  return (
    <div ref={rootRef} style={{ position: "relative" }}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={uiText("shell.appMenu.label")}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-keyshortcuts={platform === "windows" ? "F10 Alt" : "F10"}
        title={uiText("shell.appMenu.mainMenu")}
        className="cx-chrome-btn"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((current) => (current ? null : "mouse"))}
        style={{
          width: 34,
          height: 32,
          borderRadius: radii.row,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: palette.inkSecondary
        }}
      >
        <PhosphorGlyph id="list" size={iconSizes.toolbar} />
      </button>
      {open ? (
        <Dropdown align={platform === "windows" ? "left" : "right"}>
          <MenuList
            mode={mode}
            label={uiText("shell.appMenu.label")}
            entries={entries}
            initialFocus={open === "keyboard" ? "first" : "none"}
            onClose={() => setOpen(null)}
            style={{ maxHeight: "calc(100vh - 60px)", overflowY: "auto" }}
          />
        </Dropdown>
      ) : null}
    </div>
  );
}
