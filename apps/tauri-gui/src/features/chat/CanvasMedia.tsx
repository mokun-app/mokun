import { useEffect, useRef, useState, type JSX } from "react";
import {
  missingTranscriptText,
  transcriptTimestamp,
  type MediaTranscriptView
} from "../../domain/media-transcript.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export type ReadMediaTranscript = (path: string) => Promise<MediaTranscriptView>;

/** Staged `mokun-media:` URLs for the player (`stageMediaStream`). */
export interface MediaStreamPort {
  stage: (diskPath: string) => Promise<string>;
  release: (url: string) => Promise<void>;
}

/** The staged player URL of a recording, released when it changes or unmounts. */
function useStagedMediaUrl(
  stream: MediaStreamPort | null,
  diskPath: string | null
): { url: string | null; streamError: string | null } {
  const [url, setUrl] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  useEffect(() => {
    if (!stream || !diskPath) {
      setStreamError(uiText("chat.canvas.playbackDesktopOnly"));
      return;
    }
    let cancelled = false;
    let staged: string | null = null;
    void stream
      .stage(diskPath)
      .then((next) => {
        if (cancelled) {
          void stream.release(next);
          return;
        }
        staged = next;
        setUrl(next);
      })
      .catch((error: unknown) => {
        if (!cancelled) setStreamError(unknownErrorMessage(error));
      });
    return () => {
      cancelled = true;
      if (staged) void stream.release(staged);
    };
  }, [stream, diskPath]);
  return { url, streamError };
}

function useMediaTranscript(
  readTranscript: ReadMediaTranscript | null,
  path: string
): MediaTranscriptView | null {
  const [transcript, setTranscript] = useState<MediaTranscriptView | null>(null);
  useEffect(() => {
    if (!readTranscript) return;
    let cancelled = false;
    void readTranscript(path).then((next) => {
      if (!cancelled) setTranscript(next);
    });
    return () => {
      cancelled = true;
    };
  }, [readTranscript, path]);
  return transcript;
}

function MediaPlayer({
  mode,
  url,
  streamError,
  isVideo,
  mediaRef
}: {
  mode: ThemeMode;
  url: string | null;
  streamError: string | null;
  isVideo: boolean;
  mediaRef: { current: HTMLMediaElement | null };
}): JSX.Element {
  const palette = paletteFor(mode);
  const bindRef = (node: HTMLMediaElement | null): void => {
    mediaRef.current = node;
  };
  return (
    <div style={{ flexShrink: 0, padding: 12, display: "flex", justifyContent: "center" }}>
      {streamError ? (
        <span role="status" style={{ ...sizeStyle("caption"), color: palette.danger }}>
          {streamError}
        </span>
      ) : url === null ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("chat.common.loading")}
        </span>
      ) : isVideo ? (
        <video
          ref={bindRef}
          src={url}
          controls
          aria-label={uiText("chat.canvas.recording")}
          style={{
            width: "100%",
            maxHeight: "55vh",
            borderRadius: radii.row
          }}
        />
      ) : (
        <audio
          ref={bindRef}
          src={url}
          controls
          aria-label={uiText("chat.canvas.recording")}
          style={{ width: "100%" }}
        />
      )}
    </div>
  );
}

function TranscriptList({
  mode,
  transcript,
  playFrom
}: {
  mode: ThemeMode;
  transcript: MediaTranscriptView | null;
  playFrom: (seconds: number) => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  if (transcript === null) {
    return (
      <EmptyState
        mode={mode}
        glyph="circle-notch"
        text={uiText("chat.canvas.lookingForTranscript")}
      />
    );
  }
  if (transcript.kind === "error") {
    return (
      <EmptyState
        mode={mode}
        glyph="chat-text"
        title={uiText("chat.canvas.noTranscript")}
        text={transcript.message}
      />
    );
  }
  if (transcript.kind === "missing") {
    return (
      <EmptyState
        mode={mode}
        glyph="chat-text"
        title={uiText("chat.canvas.noTranscriptYet")}
        text={missingTranscriptText(transcript.folderTranscriptionOn)}
      />
    );
  }
  return (
    <>
      {transcript.lines.map((line, index) => (
        <button
          key={index}
          type="button"
          className="cx-chrome-btn"
          title={uiText("chat.canvas.playFromHere")}
          onClick={() => playFrom(line.seconds)}
          style={{
            display: "flex",
            gap: 10,
            width: "100%",
            padding: "4px 6px",
            textAlign: "start",
            alignItems: "baseline",
            background: "transparent",
            border: "none",
            borderRadius: radii.row
          }}
        >
          <span
            style={{
              width: 58,
              flexShrink: 0,
              fontFamily: fontStacks.mono,
              ...sizeStyle("monoCaption"),
              color: palette.accent
            }}
          >
            {transcriptTimestamp(line.seconds)}
          </span>
          <span style={{ ...sizeStyle("bodySmall"), color: palette.ink }}>{line.text}</span>
        </button>
      ))}
    </>
  );
}

/**
 * Audio and video with the webview's player (bytes streamed by Rust through
 * a staged `mokun-media:` URL), and the recording's transcript underneath
 * when the document cache holds one — a line jumps to where it is spoken.
 */
export function CanvasMedia({
  mode,
  path,
  diskPath,
  isVideo,
  stream,
  readTranscript
}: {
  mode: ThemeMode;
  path: string;
  diskPath: string | null;
  isVideo: boolean;
  stream: MediaStreamPort | null;
  readTranscript: ReadMediaTranscript | null;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { url, streamError } = useStagedMediaUrl(stream, diskPath);
  const transcript = useMediaTranscript(readTranscript, path);
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const playFrom = (seconds: number): void => {
    const media = mediaRef.current;
    if (!media) return;
    media.currentTime = seconds;
    // Autoplay can be refused (no gesture, engine policy) — seeking still worked.
    void Promise.resolve()
      .then(() => media.play())
      .catch(() => {});
  };
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <MediaPlayer
        mode={mode}
        url={url}
        streamError={streamError}
        isVideo={isVideo}
        mediaRef={mediaRef}
      />
      <div
        aria-label={uiText("chat.canvas.transcript")}
        style={{
          flex: 1,
          minHeight: 0,
          overflow: "auto",
          borderTop: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`,
          padding: "8px 12px"
        }}
      >
        <TranscriptList mode={mode} transcript={transcript} playFrom={playFrom} />
      </div>
    </div>
  );
}
