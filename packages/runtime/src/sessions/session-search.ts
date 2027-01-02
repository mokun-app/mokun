/**
 * Semantic search across session transcripts.
 *
 * The sidebar's substring search misses paraphrases ("that chat about plant-based
 * dining" vs "vegetarian restaurants"). This service embeds session
 * messages with the on-device model the memory features use (search text as
 * `query`, transcript chunks as `document`), caches vectors in memory per app run, and
 * serves hybrid (semantic + lexical) results. When embeddings are not
 * configured it degrades to lexical-only — the Swift sidebar keeps working
 * either way.
 *
 * Index strategy: lazy and incremental. Nothing is embedded until the first
 * search; per session, only messages beyond the last indexed count are
 * embedded on later searches, and concurrent searches share one refresh. A
 * search never waits for a whole library: past `SEMANTIC_WAIT_MS` it answers
 * from what is indexed so far while the refresh carries on for the next one. The
 * lexical side keeps each transcript's folded text the same way (keyed by
 * message count), so typing does not re-read every chat file per keystroke.
 *
 * Scope: the caller's `listSessions` (the sidebar: the project on screen);
 * `search(…, { sessions })` searches another set — the global search palette
 * passes every project's chats (`agent/global-search.ts`).
 */

import { cosineSimilarity } from "../embeddings/contrastive-match.js";
import type { EmbeddingKind } from "../embeddings/embedding-provider.js";
import { withDeadline } from "../utils/deadline.js";
import {
  foldForMatch,
  graphemeCutIndex,
  rawIndexAtFolded,
  searchTerms,
  segmentWords
} from "../utils/text-segmentation.js";
import { onSessionEnd } from "../utils/session-end.js";
import { authoredAnswerText } from "../utils/authored-answer-text.js";
import { withoutInputMarks } from "../utils/piped-input.js";
import { previewOfAnswer } from "./session-preview.js";
import { truncate } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface SessionSearchHit {
  sessionId: string;
  title: string;
  snippet: string;
  score: number;
  matchType: "semantic" | "lexical";
  /** The user or assistant message the snippet is from; absent for a title and for a tool's output. */
  messageId?: string;
}

export interface SessionLike {
  id: string;
  title?: string;
  messageCount: number;
}

/** A stored row as search reads it; `modelText` is an answer without its citation links. */
interface SearchedMessage {
  id?: string;
  role: string;
  text: string;
  modelText?: string;
}

interface SessionContent {
  messages: SearchedMessage[];
}

/** A passage and the message it is from. */
interface SearchedChunk {
  text: string;
  messageId?: string;
}

interface IndexedSession {
  messageCount: number;
  chunks: Array<SearchedChunk & { vector: number[] }>;
}

/** A transcript's messages, raw (snippets) and folded (matching). */
interface LexicalSession {
  messageCount: number;
  messages: Array<{ role: string; raw: string; folded: string; messageId?: string }>;
}

const MAX_CHUNKS_PER_SESSION = 60; // @provenance cap
const CHUNK_CHARS = 600;
const SNIPPET_CHARS = 140;
const MIN_SEMANTIC_QUERY_TERMS = 2;
/** What a typed query waits for the on-device model before it answers with less. @provenance design */
const SEMANTIC_WAIT_MS = 1_500;
/**
 * Query→chunk cosine floor (query embedded as `query`, chunks as `document`).
 * Calibrated 2026-10-07 against the bundled EmbeddingGemma 2 (q4,
 * `embeddings/calibration/run-threshold-calibration.ts`): relevant chat
 * chunks scored 0.738–0.871, unrelated ones ≤ 0.652 — 6/6 hits, 0/90 false
 * at 0.70. Embedding the query as a document (before) pushed unrelated chunks
 * to 0.691 and relevant ones down to 0.761.
 * @provenance calibrated
 */
export const SESSION_SEMANTIC_MIN_SCORE = 0.7;

const searchedText = (message: SearchedMessage): string =>
  withoutInputMarks(authoredAnswerText(message));

/** One line: lists show a hit in a single row, which a line break would cut before the match. */
const snippetOf = (passage: string): string =>
  truncate(passage.replace(/\s+/g, " ").trim(), SNIPPET_CHARS, "");

const isConversation = (message: { role: string }): boolean =>
  message.role === "user" || message.role === "assistant";

/** Only what somebody said has a place of its own in the transcript a client shows. */
const messageIdOf = (message: SearchedMessage): { messageId?: string } =>
  message.id && isConversation(message) ? { messageId: message.id } : {};

/** Split conversational messages into embeddable chunks. */
export function chunkMessages(messages: SearchedMessage[]): SearchedChunk[] {
  const chunks: SearchedChunk[] = [];
  for (const message of messages) {
    if (!isConversation(message)) continue;
    const text = searchedText(message).trim();
    if (text.length === 0) continue;
    for (let i = 0; i < text.length; i += CHUNK_CHARS) {
      chunks.push({ text: text.slice(i, i + CHUNK_CHARS), ...messageIdOf(message) });
      if (chunks.length >= MAX_CHUNKS_PER_SESSION) return chunks;
    }
  }
  return chunks;
}

/** Searchable words of the query (ICU words: unspaced scripts count word by word). */
function semanticSearchTerms(query: string): string[] {
  return searchTerms(query, MIN_SEMANTIC_QUERY_TERMS);
}

export class SessionSearchService {
  private readonly index = new Map<string, IndexedSession>();
  private readonly lexicalIndex = new Map<string, LexicalSession>();
  /** One embedding refresh at a time: overlapping searches wait instead of re-embedding. */
  private refreshChain: Promise<void> = Promise.resolve();

  constructor(
    private readonly deps: {
      listSessions: () => SessionLike[];
      loadSession: (id: string) => SessionContent | null;
      /** Returns null when embeddings are unavailable/unconfigured. */
      embed: (texts: string[], kind: EmbeddingKind) => Promise<number[][] | null>;
    }
  ) {
    this.stopListening = onSessionEnd((sessionId) => this.forget(sessionId));
  }

  private readonly stopListening: () => void;

  /** Stop following session ends (the service itself is being dropped). */
  dispose(): void {
    this.stopListening();
  }

  /** A chat that no longer exists leaves neither its vectors nor its folded text behind. */
  forget(sessionId: string): void {
    this.index.delete(sessionId);
    this.lexicalIndex.delete(sessionId);
  }

  async search(
    query: string,
    limit = 15,
    options: {
      sessions?: readonly SessionLike[];
      /** Match what the user and the assistant wrote only, never a tool or system row. */
      conversationOnly?: boolean;
    } = {}
  ): Promise<SessionSearchHit[]> {
    const q = query.trim();
    if (q.length === 0) return [];
    const sessions = options.sessions ?? this.deps.listSessions();

    const lexical = this.lexicalSearch(q, sessions, limit, options.conversationOnly === true);
    if (semanticSearchTerms(q).length < MIN_SEMANTIC_QUERY_TERMS) {
      return lexical;
    }

    const askedAt = Date.now();
    const queryVectors = await withDeadline(this.deps.embed([q], "query"), SEMANTIC_WAIT_MS, null);
    const queryVector = queryVectors?.[0];
    if (!queryVector || queryVector.length === 0) return lexical;
    const left = Math.max(0, SEMANTIC_WAIT_MS - (Date.now() - askedAt));
    await withDeadline(this.refreshInTurn(sessions), left, null);
    return this.withSemanticHits(queryVector, lexical, sessions, limit);
  }

  /** Queues one refresh behind the running one; a failed refresh leaves the index as it was. */
  private refreshInTurn(sessions: readonly SessionLike[]): Promise<void> {
    this.refreshChain = this.refreshChain
      .then(() => this.refreshIndex(sessions))
      .catch((error: unknown) => noteSuppressedError("session-search.search", error, "probe"));
    return this.refreshChain;
  }

  private withSemanticHits(
    queryVector: number[],
    lexical: readonly SessionSearchHit[],
    sessions: readonly SessionLike[],
    limit: number
  ): SessionSearchHit[] {
    const semantic: SessionSearchHit[] = [];
    for (const session of sessions) {
      const indexed = this.index.get(session.id);
      if (!indexed || indexed.chunks.length === 0) continue;
      let best = 0;
      let bestChunk: SearchedChunk = { text: "" };
      for (const chunk of indexed.chunks) {
        const score = cosineSimilarity(queryVector, chunk.vector);
        if (score > best) {
          best = score;
          bestChunk = chunk;
        }
      }
      if (best >= SESSION_SEMANTIC_MIN_SCORE) {
        semantic.push({
          sessionId: session.id,
          title: session.title ?? "Untitled",
          snippet: snippetOf(bestChunk.text),
          score: best,
          matchType: "semantic",
          ...(bestChunk.messageId ? { messageId: bestChunk.messageId } : {})
        });
      }
    }
    semantic.sort((a, b) => b.score - a.score);

    // Merge: semantic hits lead; lexical fills sessions semantics missed.
    const seen = new Set(semantic.map((h) => h.sessionId));
    const merged = [...semantic];
    for (const hit of lexical) {
      if (!seen.has(hit.sessionId)) merged.push(hit);
    }
    return merged.slice(0, limit);
  }

  private lexicalSearch(
    query: string,
    sessions: readonly SessionLike[],
    limit: number,
    conversationOnly = false
  ): SessionSearchHit[] {
    const needle = foldForMatch(query);
    const words = [...new Set(segmentWords(needle))];
    const hits: SessionSearchHit[] = [];
    // A chat whose message holds every query word, but not the phrase, ranks behind the phrase hits.
    const wordHits: SessionSearchHit[] = [];
    for (const session of sessions) {
      const title = session.title ?? "";
      if (foldForMatch(title).includes(needle)) {
        hits.push({
          sessionId: session.id,
          title: title || "Untitled",
          snippet: title,
          score: 0.3,
          matchType: "lexical"
        });
        if (hits.length >= limit) break;
        continue;
      }
      const read = this.lexicalSession(session);
      if (!read) continue;
      const content = conversationOnly ? { messages: read.messages.filter(isConversation) } : read;
      const hit = (message: LexicalSession["messages"][number], at: number): SessionSearchHit => {
        const start = Math.max(0, rawIndexAtFolded(message.raw, at) - 40);
        return {
          sessionId: session.id,
          title: title || "Untitled",
          snippet: snippetOf(message.raw.slice(start)),
          score: 0.3,
          matchType: "lexical",
          ...(message.messageId ? { messageId: message.messageId } : {})
        };
      };
      const phrase = content.messages.find((message) => message.folded.includes(needle));
      if (phrase) {
        hits.push(hit(phrase, phrase.folded.indexOf(needle)));
        if (hits.length >= limit) break;
        continue;
      }
      if (words.length < 2) continue;
      const scattered = content.messages.find((message) =>
        words.every((word) => message.folded.includes(word))
      );
      if (scattered) wordHits.push(hit(scattered, scattered.folded.indexOf(words[0]!)));
    }
    return [...hits, ...wordHits].slice(0, limit);
  }

  /**
   * A chat's one-line preview for an empty-query list: its last assistant
   * message with visible prose, else its last user message; "" when the
   * transcript cannot be read.
   */
  previewOf(session: SessionLike): string {
    const content = this.lexicalSession(session);
    if (!content) return "";
    for (const role of ["assistant", "user"]) {
      for (let i = content.messages.length - 1; i >= 0; i -= 1) {
        const message = content.messages[i]!;
        if (message.role !== role) continue;
        const preview = previewOfAnswer(message.raw);
        if (preview) return preview.slice(0, graphemeCutIndex(preview, SNIPPET_CHARS)).trimEnd();
      }
    }
    return "";
  }

  /** The transcript's folded text, re-read only when the chat has new messages. */
  private lexicalSession(session: SessionLike): LexicalSession | null {
    const cached = this.lexicalIndex.get(session.id);
    if (cached && cached.messageCount === session.messageCount) return cached;
    const content = this.deps.loadSession(session.id);
    if (!content) {
      this.lexicalIndex.delete(session.id);
      return null;
    }
    const entry: LexicalSession = {
      messageCount: session.messageCount,
      messages: content.messages
        .filter((message) => message.text.length > 0)
        .map((message) => {
          const raw = searchedText(message);
          return { role: message.role, raw, folded: foldForMatch(raw), ...messageIdOf(message) };
        })
    };
    this.lexicalIndex.set(session.id, entry);
    return entry;
  }

  /** Embed any sessions (or new messages) the index hasn't seen yet. */
  private async refreshIndex(sessions: readonly SessionLike[]): Promise<void> {
    for (const session of sessions) {
      const existing = this.index.get(session.id);
      if (existing && existing.messageCount >= session.messageCount) continue;

      const content = this.deps.loadSession(session.id);
      if (!content) {
        this.index.delete(session.id);
        continue;
      }
      const chunks = chunkMessages(content.messages);
      const newChunks = existing ? chunks.slice(existing.chunks.length) : chunks;
      if (newChunks.length === 0) {
        this.index.set(session.id, {
          messageCount: session.messageCount,
          chunks: existing?.chunks ?? []
        });
        continue;
      }

      const vectors = await this.deps.embed(
        newChunks.map((chunk) => chunk.text),
        "document"
      );
      if (!vectors) return; // embeddings went away mid-search — keep what we have
      const embedded = newChunks
        .map((chunk, i) => ({ ...chunk, vector: vectors[i] ?? [] }))
        .filter((c) => c.vector.length > 0);
      this.index.set(session.id, {
        messageCount: session.messageCount,
        chunks: [...(existing?.chunks ?? []), ...embedded]
      });
    }
  }
}
