/**
 * What a page in the browser pane asks of the browser's own UI (runtime
 * `browserPane.prompt`, `tools/browser-pane/browser-pane-prompts.ts`): a
 * dialog, a passkey, a dropdown list, a file chooser or a sign-in. Mirrors Swift
 * `BrowserPanePrompt`; the user's answer goes back as `browserPanePrompt`.
 */

import type { FittedImage } from "./browser-pane.js";
import { isRecord } from "./is-record.js";

export type BrowserPageDialog = "alert" | "confirm" | "prompt" | "beforeunload";

export interface BrowserPageSelectOption {
  label: string;
  disabled: boolean;
  group?: string;
}

export type BrowserPagePrompt = { id: string; site: string } & (
  | { kind: "dialog"; dialog: BrowserPageDialog; message: string; defaultValue: string }
  | { kind: "passkey"; operation: "sign_in" | "create" }
  | {
      kind: "select";
      options: BrowserPageSelectOption[];
      selected: number;
      anchor: { x: number; y: number; width: number; height: number };
    }
  | { kind: "file"; multiple: boolean; accept: string }
  /** An HTTP Basic sign-in the site asks for; `realm` is the server's own text. */
  | { kind: "auth"; realm: string }
);

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readOption(value: unknown): BrowserPageSelectOption[] {
  if (!isRecord(value)) return [];
  const group = str(value.group);
  return [
    { label: str(value.label), disabled: value.disabled === true, ...(group ? { group } : {}) }
  ];
}

/** Null for a missing or unknown prompt (an older or newer runtime). */
export function readBrowserPagePrompt(value: unknown): BrowserPagePrompt | null {
  if (!isRecord(value) || !str(value.id)) return null;
  const base = { id: str(value.id), site: str(value.site) };
  switch (value.kind) {
    case "dialog": {
      const dialog = value.dialog;
      return {
        ...base,
        kind: "dialog",
        dialog:
          dialog === "confirm" || dialog === "prompt" || dialog === "beforeunload"
            ? dialog
            : "alert",
        message: str(value.message),
        defaultValue: str(value.defaultValue)
      };
    }
    case "passkey":
      return {
        ...base,
        kind: "passkey",
        operation: value.operation === "create" ? "create" : "sign_in"
      };
    case "select": {
      const anchor = isRecord(value.anchor) ? value.anchor : {};
      return {
        ...base,
        kind: "select",
        options: Array.isArray(value.options) ? value.options.flatMap(readOption) : [],
        selected: num(value.selected),
        anchor: {
          x: num(anchor.x),
          y: num(anchor.y),
          width: num(anchor.width),
          height: num(anchor.height)
        }
      };
    }
    case "file":
      return {
        ...base,
        kind: "file",
        multiple: value.multiple === true,
        accept: str(value.accept)
      };
    case "auth":
      return { ...base, kind: "auth", realm: str(value.realm) };
    default:
      return null;
  }
}

/** A viewport CSS px box → the page area, where the frame is drawn `fitted`. */
export function promptAnchorBox(
  anchor: { x: number; y: number; width: number; height: number },
  fitted: FittedImage,
  viewport: { width: number; height: number }
): { left: number; top: number; width: number; height: number } {
  if (viewport.width <= 0 || viewport.height <= 0) return { left: 0, top: 0, width: 0, height: 0 };
  const sx = fitted.width / viewport.width;
  const sy = fitted.height / viewport.height;
  return {
    left: fitted.left + anchor.x * sx,
    top: fitted.top + anchor.y * sy,
    width: anchor.width * sx,
    height: anchor.height * sy
  };
}
