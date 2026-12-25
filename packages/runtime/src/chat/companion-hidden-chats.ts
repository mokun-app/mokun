// ── Code chats while the phone may not have them ───────────────────────────
// With "Allow code chats from your phone" off, the code runtimes are closed at the
// gateway, but the chat runtime reads the same session store and could list, read,
// open and stream a repo's chats. Every byte between a phone and that runtime passes
// the gateway, so two rules hold there, for every method, route and frame:
// - a request that names a hidden chat is not forwarded (many methods open or create
//   whatever id they are given, so none of them may see it);
// - nothing of a hidden chat is sent back, whether the phone asked or not.
import { isRecord } from "../utils/unknown-record.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface HiddenChatScreen {
  /** The hidden chat a request URL (path and query) names. */
  namedByUrl(url: string): string | undefined;
  /** The hidden chat an action body names, anywhere in it. */
  namedByBody(body: string): string | undefined;
  /**
   * A JSON reply or socket frame without the rows, map keys and references of hidden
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
 * Lists that are the content of the chat being shown (transcript rows, a delta's upserts,
 * turn steps, tool records). A row there may mention another chat, but it is never that
 * chat's row, and clients patch these lists by position and id: none is left out.
 */
const CONTENT_LISTS: ReadonlySet<string> = new Set([
  "messages",
  "upsert",
  "steps",
  "upsertSteps",
  "toolCallRecords"
]);

/**
 * Provenance records that are nothing without the chat they name (`LibraryOrigin`,
 * `SessionMessageOrigin`, which also carries its title). Other references are plain fields
 * (`Lineage.source.sessionId`, `sourceSessionId`) and go as such.
 */
const CHAT_PROVENANCE: ReadonlySet<string> = new Set(["origin", "fromSession"]);

/**
 * Whether a list entry is a hidden chat's own row: it is the id, or its `id` or `sessionId`
 * is. A library file's `sessionId` says which chat it came from; the file is the project's.
 */
function isHiddenRow(entry: unknown, hidden: ReadonlySet<string>): boolean {
  if (typeof entry === "string") return hidden.has(entry);
  if (!isRecord(entry)) return false;
  const own = entry.area === "library" ? [entry.id] : [entry.id, entry.sessionId];
  return own.some((id) => typeof id === "string" && hidden.has(id));
}

/** Whether a field only refers to a hidden chat, so it is left out of what carries it. */
function refersToHidden(
  holder: Record<string, unknown>,
  key: string,
  item: unknown,
  hidden: ReadonlySet<string>
): boolean {
  if (typeof item === "string" && hidden.has(item)) return true;
  if (CHAT_PROVENANCE.has(key)) {
    return isRecord(item) && typeof item.sessionId === "string" && hidden.has(item.sessionId);
  }
  // The title beside a chat reference names that chat.
  return (
    key === "sessionTitle" && typeof holder.sessionId === "string" && hidden.has(holder.sessionId)
  );
}

/** `content`: inside the shown chat's own lists, where references go and rows stay. */
function withoutHidden(value: unknown, hidden: ReadonlySet<string>, content = false): unknown {
  if (Array.isArray(value)) {
    const rows = content ? value : value.filter((item) => !isHiddenRow(item, hidden));
    return rows.map((item) => withoutHidden(item, hidden, content));
  }
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key, item]) => !hidden.has(key) && !refersToHidden(value, key, item, hidden))
      .map(([key, item]) => [key, withoutHidden(item, hidden, content || CONTENT_LISTS.has(key))])
  );
}
