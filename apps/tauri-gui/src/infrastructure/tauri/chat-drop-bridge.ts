/**
 * Native OS file-drop channel for chat attachments.
 *
 * Tauri intercepts OS file drops before the webview sees HTML5 `drop`
 * events. Rust (`chat_attachments.rs`) turns each dropped file into a
 * one-shot `chatAttachment` grant, refuses folders, and emits one event
 * with hover positions and the grants — the renderer never receives the
 * dropped paths, only names and opaque grant ids.
 */

import { listen } from "@tauri-apps/api/event";
import { isRecord } from "../../domain/is-record.js";

export const CHAT_DROP_EVENT = "mokun://chat-drop";

export interface NativeDropGrant {
  grantId: string;
  name: string;
}

export interface NativeDropRejection {
  name: string;
  reason: "folder" | "unavailable" | "limit";
}

/** Positions are physical pixels relative to the webview (Tauri convention). */
export type NativeChatDrop =
  | { phase: "hover"; x: number; y: number }
  | { phase: "leave" }
  | {
      phase: "drop";
      x: number;
      y: number;
      grants: NativeDropGrant[];
      rejected: NativeDropRejection[];
    };

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Tolerant decoder for the Rust `ChatDropEvent` payload. */
export function readNativeChatDrop(payload: unknown): NativeChatDrop | null {
  if (!isRecord(payload)) return null;
  if (payload.phase === "leave") return { phase: "leave" };
  const x = finite(payload.x);
  const y = finite(payload.y);
  if (x === null || y === null) return null;
  if (payload.phase === "hover") return { phase: "hover", x, y };
  if (payload.phase !== "drop") return null;
  const grants = Array.isArray(payload.grants)
    ? payload.grants.flatMap((entry): NativeDropGrant[] =>
        isRecord(entry) &&
        typeof entry.grantId === "string" &&
        entry.grantId.length > 0 &&
        typeof entry.name === "string"
          ? [{ grantId: entry.grantId, name: entry.name }]
          : []
      )
    : [];
  const rejected = Array.isArray(payload.rejected)
    ? payload.rejected.flatMap((entry): NativeDropRejection[] =>
        isRecord(entry) &&
        typeof entry.name === "string" &&
        (entry.reason === "folder" || entry.reason === "unavailable" || entry.reason === "limit")
          ? [{ name: entry.name, reason: entry.reason }]
          : []
      )
    : [];
  return { phase: "drop", x, y, grants, rejected };
}

export async function subscribeNativeChatDrop(
  handler: (event: NativeChatDrop) => void
): Promise<() => void> {
  return listen<unknown>(CHAT_DROP_EVENT, (event) => {
    const parsed = readNativeChatDrop(event.payload);
    if (parsed) handler(parsed);
  });
}
