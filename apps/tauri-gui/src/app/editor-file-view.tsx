/** The Canvas viewers in the workspace editor: a file shows the same in both places. */

import type { ReactNode } from "react";
import { canvasRendererFor } from "../domain/canvas-renderer.js";
import { CanvasFileBody, type CanvasReaders } from "../features/chat/CanvasFileBody.js";
import { CanvasMedia, type MediaStreamPort } from "../features/chat/CanvasMedia.js";
import type { ThemeMode } from "../ui/theme/tokens.js";

export function editorFileView(input: {
  mode: ThemeMode;
  path: string;
  revision: number;
  readers: CanvasReaders;
  stream: MediaStreamPort | null;
}): ReactNode {
  const { mode, path, revision, readers, stream } = input;
  const renderer = canvasRendererFor(path);
  switch (renderer) {
    case "audio":
    case "video":
      return (
        <CanvasMedia
          key={path}
          mode={mode}
          path={path}
          diskPath={path}
          isVideo={renderer === "video"}
          stream={stream}
          readTranscript={readers.transcript}
        />
      );
    case "pdf":
    case "office":
    case "table":
    case "notebook":
      return (
        <CanvasFileBody
          key={path}
          mode={mode}
          sessionId={null}
          relativePath={path}
          renderer={renderer}
          revision={revision}
          loader={null}
          readers={readers}
        />
      );
    default:
      return null;
  }
}
