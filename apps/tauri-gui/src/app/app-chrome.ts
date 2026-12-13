/**
 * App chrome helpers: window width, OS appearance and theme sync hooks.
 * (Connection labels live in `application/derived/connection-notice.ts`.)
 * The width hook is live — the shell recomputes its three-region layout on
 * every window resize (responsive parity with `MainShellLayout`).
 */

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { shellThemeSet, type AppShellState } from "../application/app-shell-store.js";
import { createFrameCoalescer } from "../ui/primitives/frame-coalescer.js";
import { setIncreasedContrast } from "../ui/theme/tokens.js";

/**
 * Window width in px, at most one state write per animation frame (resize
 * events fire faster than frames paint). Its one consumer, `useShellLayout`,
 * needs the pixel value (companion clamp, drag maxima), not just a breakpoint.
 */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const resized = createFrameCoalescer<number>(setWidth);
    const onResize = (): void => resized.push(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      resized.cancel();
    };
  }, []);
  return width;
}

/** Live OS dark-mode preference; updates when the system appearance changes. */
export function usePrefersDark(): boolean {
  const [prefers, setPrefers] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (): void => setPrefers(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return prefers;
}

/**
 * Live OS "Increase contrast" preference (`prefers-contrast: more`). Writes it
 * into the palette owner before the first render and on every change; the
 * returned value is state, so the caller re-renders with the stronger palette.
 */
export function usePrefersMoreContrast(): boolean {
  const [more, setMore] = useState(() => {
    const on =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-contrast: more)").matches;
    setIncreasedContrast(on);
    return on;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-contrast: more)");
    const onChange = (): void => {
      setIncreasedContrast(query.matches);
      setMore(query.matches);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return more;
}

/** Keep the shell's effective theme in sync with the preference + OS appearance. */
export function useShellThemeSync(
  prefersDark: boolean,
  setShell: Dispatch<SetStateAction<AppShellState>>
): void {
  useEffect(() => {
    setShell((prev) => shellThemeSet(prev, prev.themePreference, prefersDark));
  }, [prefersDark, setShell]);
}
