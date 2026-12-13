/**
 * Runtime hooks extracted from `App.tsx`: the native artifact-preview loader
 * (bytes, plus live HTML pages through the Design preview's frame staging)
 * and the surface-dependent slash-command catalog. Keeps the app container
 * orchestration-only and under the structural-debt threshold.
 */

import { useEffect, useMemo, useState } from "react";
import { artifactRouteRef } from "../application/artifact-catalog.js";
import type { ShellChatView } from "../application/chat-store.js";
import type { ComposerCommandView } from "../domain/composer-commands.js";
import {
  closeArtifactPreview,
  desktopBridgeAvailable,
  prepareArtifactPreview,
  readArtifactPreview
} from "../infrastructure/tauri/desktop-bridge.js";
import { releaseDesignPreview, stageDesignPreview } from "../infrastructure/tauri/design-bridge.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import type { AppCommands } from "./use-app-commands.js";

export function useArtifactPreviewLoader(view: ShellChatView): ArtifactPreviewLoader | null {
  return useMemo<ArtifactPreviewLoader | null>(() => {
    if (!desktopBridgeAvailable()) return null;
    const connectionId = view.stream.connectionId;
    if (!connectionId) return null;
    return {
      // A working-folder file arrives as an absolute path and travels as `@fs/…`.
      prepare: (sessionId, relativePath) =>
        prepareArtifactPreview(connectionId, sessionId, artifactRouteRef(relativePath)),
      read: readArtifactPreview,
      close: closeArtifactPreview,
      // Live pages: the Design preview's staging (`mokun-design:`), one transport.
      pages: { connectionId, frame: { stage: stageDesignPreview, release: releaseDesignPreview } }
    };
  }, [view.stream.connectionId]);
}

/** Slash commands are surface-dependent; reload when ready or the surface changes. */
export function useComposerCommands(
  commands: AppCommands,
  surface: "chat" | "code",
  ready: boolean
): ComposerCommandView[] {
  const [composerCommands, setComposerCommands] = useState<ComposerCommandView[]>([]);
  const load = commands.loadComposerCommands;
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    load()
      .then((value) => {
        if (!cancelled) setComposerCommands(value);
      })
      .catch(() => {
        // Not connected (e.g. mid-switch) — palette stays empty until ready.
      });
    return () => {
      cancelled = true;
    };
  }, [ready, load, surface]);
  return composerCommands;
}
