// ── Code chats while the phone may not have them ───────────────────────────
// With "Allow code chats from your phone" off, the code runtimes are closed at the
// gateway, but the chat runtime reads the same session store and could list, read,
// open and stream a repo's chats. Every byte between a phone and that runtime passes
// the gateway, so two rules hold there, for every method, route and frame:
// - a request that names a hidden chat is not forwarded (many methods open or create
//   whatever id they are given, so none of them may see it);
// - nothing of a hidden chat is sent back, whether the phone asked or not.
import { isRecord, noteSuppressedError } from "@mokun/runtime";

export interface HiddenChatScreen {
  /** The hidden chat a request URL (path and query) names. */
  namedByUrl(url: string): string | undefined;
  /** The hidden chat an action body names, anywhere in it. */
  namedByBody(body: string): string | undefined;
  /**
   * A JSON reply or socket frame without the entries, map keys and fields of hidden
   * chats; null when it is a hidden chat's own (or unreadable) and nothing may go out.
   */
  cleared(text: string): string | null;
}

/** The envelope id an action body carries, for an answer the gateway gives itself. */
export function actionIdOf(body: string): string {
  const parsed = parseJson(body);
  return isRecord(parsed) && typeof parsed.id === "string" ? parsed.id : "";
}

export function hiddenChatScreen(hidden: ReadonlySet<string>): HiddenChatScreen {
  const hiddenId = (value: string): string | undefined => {
    const id = value.trim();
    return hidden.has(id) ? id : undefined;
  };
  return {
    namedByUrl: (url) => {
      const parsed = new URL(url, "http://screen.invalid");
      const parts = [...parsed.pathname.split("/").map(decodedSegment)];
      return [...parts, ...parsed.searchParams.values()].map(hiddenId).find(Boolean);
    },
    namedByBody: (body) => firstString(parseJson(body), hiddenId),
    cleared: (text) => {
      const parsed = parseJson(text);
      if (parsed === undefined || isOfHiddenChat(parsed, hidden)) return null;
      return JSON.stringify(withoutHidden(parsed, hidden));
    }
  };
}

function decodedSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch (error) {
    noteSuppressedError("companion-hidden-chats.segment", error, "probe");
    return segment;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    noteSuppressedError("companion-hidden-chats.parse", error, "probe");
    return undefined;
  }
}

/** The first hit of `match` over every string and object key in `value`. */
function firstString(
  value: unknown,
  match: (text: string) => string | undefined
): string | undefined {
  if (typeof value === "string") return match(value);
  if (typeof value !== "object" || value === null) return undefined;
  for (const [key, item] of Object.entries(value)) {
    const hit = (Array.isArray(value) ? undefined : match(key)) ?? firstString(item, match);
    if (hit) return hit;
  }
  return undefined;
}

/** A state snapshot, state patch or result whose own chat is hidden: all of it is that chat's. */
function isOfHiddenChat(document: unknown, hidden: ReadonlySet<string>): boolean {
  if (!isRecord(document)) return false;
  return [document, document.data, document.result].some(
    (part) => isRecord(part) && typeof part.sessionId === "string" && hidden.has(part.sessionId)
  );
}

/**
 * Whether a list entry is about a hidden chat: it is the id, or holds it in a field of
 * its own or of a nested object, under any name. Lists inside are judged entry by entry.
 */
function namesHidden(value: unknown, hidden: ReadonlySet<string>): boolean {
  if (typeof value === "string") return hidden.has(value);
  if (!isRecord(value)) return false;
  return Object.values(value).some((item) => namesHidden(item, hidden));
}

function withoutHidden(value: unknown, hidden: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) {
    return value
      .filter((item) => !namesHidden(item, hidden))
      .map((item) => withoutHidden(item, hidden));
  }
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, item]) => !hidden.has(key) && !(typeof item === "string" && hidden.has(item)))
      .map(([key, item]) => [key, withoutHidden(item, hidden)])
  );
}
