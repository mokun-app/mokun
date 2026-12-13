/**
 * The whole text of a message the wire cut short (`textDeferred`). The runtime
 * ships a bounded preview of an oversized user / assistant body; the rest comes
 * from `fetchMessageDetails` on demand, and every consumer of the text (paint,
 * copy, edit, read aloud) goes through here so none of them uses the preview as
 * if it were the message.
 */

import { useCallback, useState } from "react";
import type { ChatMessage } from "../../domain/presentation.js";

export type MessageBodyFetcher = (messageId: string) => Promise<{ text?: string | null } | null>;

/** The full text, the wire text when nothing was cut, or null when the fetch failed. */
export async function loadFullMessageText(
  message: ChatMessage,
  fetchBody: MessageBodyFetcher | undefined
): Promise<string | null> {
  if (message.textDeferred !== true || !fetchBody) return message.text;
  try {
    const details = await fetchBody(message.id);
    return typeof details?.text === "string" && details.text.length > 0 ? details.text : null;
  } catch {
    return null;
  }
}

export interface FullMessageText {
  /** What to paint: the full body once loaded, else the wire text. */
  text: string;
  /** The wire text is a preview that can still be expanded. */
  deferred: boolean;
  /** A fetch is available; without one the preview is all there is. */
  canLoad: boolean;
  loading: boolean;
  failed: boolean;
  /** Resolves the full text (loading it once), or null when it could not be loaded. */
  load: () => Promise<string | null>;
}

export function useFullMessageText(
  message: ChatMessage,
  fetchBody: MessageBodyFetcher | undefined
): FullMessageText {
  const [loaded, setLoaded] = useState<{ id: string; wire: string; text: string } | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "failed">("idle");
  // A patched row brings a new preview: the body loaded for the old one is stale.
  const full =
    loaded !== null && loaded.id === message.id && loaded.wire === message.text
      ? loaded.text
      : null;
  const deferred = message.textDeferred === true && full === null;

  const load = useCallback(async (): Promise<string | null> => {
    if (message.textDeferred !== true) return message.text;
    if (full !== null) return full;
    setStatus("loading");
    const text = await loadFullMessageText(message, fetchBody);
    if (text === null) {
      setStatus("failed");
      return null;
    }
    setLoaded({ id: message.id, wire: message.text, text });
    setStatus("idle");
    return text;
  }, [message, full, fetchBody]);

  return {
    text: full ?? message.text,
    deferred,
    canLoad: fetchBody !== undefined,
    loading: status === "loading",
    failed: status === "failed",
    load
  };
}

/** What the read-aloud button speaks: the text on hand, and how to get the whole body when that is a preview. */
export function readAloudSource(body: FullMessageText): {
  text: string;
  resolveText: (() => Promise<string | null>) | undefined;
} {
  return { text: body.text, resolveText: body.deferred && body.canLoad ? body.load : undefined };
}
