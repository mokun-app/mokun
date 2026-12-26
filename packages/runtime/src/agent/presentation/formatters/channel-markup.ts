import { maskQuotedMarkup, readMasked } from "../../dialect/quoted-markup.js";

export interface ChannelMarkupParts {
  visibleContent: string;
  reasoningContent: string;
  hadChannelMarkup: boolean;
}

const CHANNEL_MARKER_RE =
  /<\|?channel\|?>\s*(thought|analysis|commentary|final)\b\s*(?:<\|?message\|?>)?/gi;

function normalizeChannelMarkup(text: string): string {
  // Gemma occasionally emits the opening token as `<|channel>` and the
  // transition to visible output as `<channel|>`. Treat that asymmetric
  // boundary as an implicit final channel before splitting.
  return text.replace(/<channel\|>/gi, "<channel>final\n");
}

/** Removes channel and message tokens outside quoted code. */
export function stripChannelMarkupTokens(text: string): string {
  const quoted = maskQuotedMarkup(text);
  return quoted.restore(
    normalizeChannelMarkup(quoted.text)
      .replace(
        /<\|?channel\|?>\s*(?:(?:thought|analysis|commentary|final)\b)?\s*(?:<\|?message\|?>)?/gi,
        ""
      )
      .replace(/<\/channel>/gi, "")
      .replace(/<\/?message>|<\|(?:message|end)\|>/gi, "")
      .trim()
  );
}

export function splitChannelMarkupContent(content: string): ChannelMarkupParts | undefined {
  const quoted = maskQuotedMarkup(content);
  const parts = readMasked(() => splitMaskedChannels(quoted.text));
  return (
    parts && {
      ...parts,
      visibleContent: quoted.restore(parts.visibleContent),
      reasoningContent: quoted.restore(parts.reasoningContent)
    }
  );
}

function splitMaskedChannels(content: string): ChannelMarkupParts | undefined {
  const normalizedContent = normalizeChannelMarkup(content);
  const markers = [...normalizedContent.matchAll(CHANNEL_MARKER_RE)];
  if (markers.length === 0) return undefined;

  const firstMarkerIndex = markers[0]?.index ?? 0;
  const visiblePrefix = normalizedContent.slice(0, firstMarkerIndex);
  const hasVisiblePrefix = stripChannelMarkupTokens(visiblePrefix).length > 0;
  const finalMarker = [...markers].reverse().find((match) => match[1]?.toLowerCase() === "final");
  if (finalMarker?.index !== undefined) {
    const finalStart = finalMarker.index + finalMarker[0].length;
    const finalContent = stripChannelMarkupTokens(normalizedContent.slice(finalStart));
    return {
      visibleContent: hasVisiblePrefix
        ? [stripChannelMarkupTokens(visiblePrefix), finalContent]
            .filter((part) => part.length > 0)
            .join("\n\n")
        : finalContent,
      reasoningContent: hasVisiblePrefix
        ? stripChannelMarkupTokens(normalizedContent.slice(firstMarkerIndex, finalMarker.index))
        : stripChannelMarkupTokens(normalizedContent.slice(0, finalMarker.index)),
      hadChannelMarkup: true
    };
  }

  const hiddenMarker = markers.find((match) =>
    ["thought", "analysis", "commentary"].includes(match[1]?.toLowerCase() ?? "")
  );
  if (hiddenMarker?.index === undefined) return undefined;

  return {
    visibleContent: stripChannelMarkupTokens(normalizedContent.slice(0, hiddenMarker.index)),
    reasoningContent: stripChannelMarkupTokens(normalizedContent.slice(hiddenMarker.index)),
    hadChannelMarkup: true
  };
}

export function stripChannelMarkupForDisplay(text: string): string {
  const parts = splitChannelMarkupContent(text);
  if (parts) return parts.visibleContent;
  return stripChannelMarkupTokens(text);
}
