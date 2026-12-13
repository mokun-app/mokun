/**
 * Document-level theme owner. The palette custom properties in light.css /
 * dark.css are scoped to `[data-theme]`; setting it on `<html>` makes them
 * resolve for everything outside the shell subtree too — body-portaled menus,
 * the welcome launcher, overscroll/resize backgrounds — and `color-scheme`
 * lets native form controls, autofill and caret colors follow the theme.
 */

import { useLayoutEffect } from "react";
import type { ThemeMode } from "./tokens.js";

export function applyDocumentTheme(
  mode: ThemeMode,
  root: HTMLElement | null = typeof document === "undefined" ? null : document.documentElement
): void {
  if (!root) return;
  if (root.dataset.theme !== mode) root.dataset.theme = mode;
  if (root.style.colorScheme !== mode) root.style.colorScheme = mode;
}

/** Keeps `<html data-theme>` on the effective mode while the caller is mounted. */
export function useDocumentTheme(mode: ThemeMode): void {
  useLayoutEffect(() => {
    applyDocumentTheme(mode);
  }, [mode]);
}
