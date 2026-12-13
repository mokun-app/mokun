/**
 * Drop target for the chat column. Two sources, one outcome:
 * - native (Tauri): OS drops arrive as grants over `chat-drop-bridge`; the
 *   physical drop position is hit-tested against the chat section;
 * - browser (HTML5): `dataTransfer.files` become in-memory sources.
 * Folders are refused with a visible reason in both paths.
 */

import type { DragEvent, RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import {
  subscribeNativeChatDrop,
  type NativeDropGrant
} from "../../infrastructure/tauri/chat-drop-bridge.js";
import {
  dragCarriesFiles,
  folderRejection,
  nativeRejectionReason,
  physicalToCss,
  pointInsideRect,
  readDroppedFiles
} from "./attachment-input.js";

export interface ChatFileDropHandlers {
  onFiles: (files: File[]) => void;
  onReject: (label: string, reason: string) => void;
  /** Present only with the native bridge. */
  onGrants?: ((grants: NativeDropGrant[]) => void) | undefined;
}

export interface ChatFileDrop {
  dragActive: boolean;
  dropProps: {
    onDragEnter: (event: DragEvent<HTMLElement>) => void;
    onDragOver: (event: DragEvent<HTMLElement>) => void;
    onDragLeave: (event: DragEvent<HTMLElement>) => void;
    onDrop: (event: DragEvent<HTMLElement>) => void;
  };
}

export function useChatFileDrop(
  targetRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  handlers: ChatFileDropHandlers
): ChatFileDrop {
  const [dragActive, setDragActive] = useState(false);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  const native = Boolean(handlers.onGrants);

  useEffect(() => {
    if (!enabled || !native) return;
    let disposed = false;
    let unlisten: (() => void) | null = null;
    const inside = (x: number, y: number): boolean => {
      const target = targetRef.current;
      if (!target) return false;
      const ratio = typeof window !== "undefined" ? window.devicePixelRatio : 1;
      return pointInsideRect(physicalToCss({ x, y }, ratio), target.getBoundingClientRect());
    };
    void subscribeNativeChatDrop((event) => {
      if (event.phase === "leave") {
        setDragActive(false);
        return;
      }
      if (event.phase === "hover") {
        setDragActive(inside(event.x, event.y));
        return;
      }
      setDragActive(false);
      if (!inside(event.x, event.y)) return;
      if (event.grants.length > 0) latest.current.onGrants?.(event.grants);
      for (const rejected of event.rejected) {
        latest.current.onReject(
          rejected.name,
          nativeRejectionReason(rejected.reason, rejected.name)
        );
      }
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
      setDragActive(false);
    };
  }, [enabled, native, targetRef]);

  const accept = (event: DragEvent<HTMLElement>): boolean =>
    enabled && dragCarriesFiles(event.dataTransfer?.types);

  return {
    dragActive,
    dropProps: {
      onDragEnter: (event) => {
        if (!accept(event)) return;
        event.preventDefault();
        setDragActive(true);
      },
      onDragOver: (event) => {
        if (!accept(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        setDragActive(true);
      },
      onDragLeave: (event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        setDragActive(false);
      },
      onDrop: (event) => {
        if (!accept(event)) return;
        event.preventDefault();
        setDragActive(false);
        const { files, folders } = readDroppedFiles(event.dataTransfer);
        if (files.length > 0) latest.current.onFiles(files);
        for (const folder of folders) latest.current.onReject(folder, folderRejection(folder));
      }
    }
  };
}
