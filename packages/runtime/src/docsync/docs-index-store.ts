/**
 * Docs index — SQLite persistence for synced documentation.
 *
 * Pages are stored whole (UI/full-view + snapshot parity) AND as
 * heading-aware token chunks in an FTS5 index. Search runs BM25 over the
 * chunks with trust weighting (official sources outrank third-party), which
 * replaces the original `LIKE '%query%'` scan over raw multi-megabyte HTML.
 * Falls back to a LIKE scan over chunks when the bundled SQLite lacks FTS5.
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

import type { FetchedDocPage } from "./types.js";
import { chunkDocMarkdown } from "./doc-chunker.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { rowsOf } from "../utils/sqlite-file.js";

export interface DocSearchHit {
  tech: string;
  version: string;
  slug: string;
  url: string;
  trust: string;
  heading: string;
  content: string;
  score: number;
}

export interface DocPageMeta {
  contentHash?: string | undefined;
  etag?: string | undefined;
}

function buildFtsMatchQuery(term: string | undefined): string | undefined {
  if (!term) return undefined;
  const tokens = term.match(/[\p{L}\p{N}_]{2,}/gu)?.slice(0, 12);
  if (!tokens || tokens.length === 0) return undefined;
  return tokens.map((t) => `"${t}"*`).join(" OR ");
}

export class DocsIndexStore {
  private readonly db: DatabaseSync;
  private ftsAvailable = false;

  constructor(dbPath: string) {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.initialize();
  }

  upsertPages(pages: FetchedDocPage[]): void {
    const statement = this.db.prepare(
      `INSERT OR REPLACE INTO doc_pages
        (tech, version, slug, url, trust, content, fetched_at, content_hash, etag)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const page of pages) {
      statement.run(
        page.tech,
        page.version,
        page.slug,
        page.url,
        page.trust,
        page.content,
        page.fetchedAt,
        page.contentHash ?? null,
        page.etag ?? null
      );
      this.replacePageChunks(page);
    }
  }

  /** Stored hash/etag for a page — used for conditional re-fetch. */
  getPageMeta(tech: string, version: string, slug: string): DocPageMeta | undefined {
    const row = this.db
      .prepare(
        "SELECT content_hash, etag FROM doc_pages WHERE tech = ? AND version = ? AND slug = ?"
      )
      .get(tech, version, slug) as { content_hash: string | null; etag: string | null } | undefined;
    if (!row) return undefined;
    return { contentHash: row.content_hash ?? undefined, etag: row.etag ?? undefined };
  }

  /** Remove pages (and their chunks) whose slug is no longer in the source registry. */
  deleteOrphanedPages(tech: string, version: string, keepSlugs: string[]): number {
    const rows = this.db
      .prepare("SELECT slug FROM doc_pages WHERE tech = ? AND version = ?")
      .all(tech, version) as Array<{ slug: string }>;
    const keep = new Set(keepSlugs);
    let removed = 0;
    for (const row of rows) {
      if (keep.has(row.slug)) continue;
      this.deleteChunks(tech, version, row.slug);
      this.db
        .prepare("DELETE FROM doc_pages WHERE tech = ? AND version = ? AND slug = ?")
        .run(tech, version, row.slug);
      removed++;
    }
    return removed;
  }

  /** Remove an entire tech@version (used by prune). */
  deleteVersion(tech: string, version: string): void {
    const rows = this.db
      .prepare("SELECT slug FROM doc_pages WHERE tech = ? AND version = ?")
      .all(tech, version) as Array<{ slug: string }>;
    for (const row of rows) this.deleteChunks(tech, version, row.slug);
    this.db.prepare("DELETE FROM doc_pages WHERE tech = ? AND version = ?").run(tech, version);
  }

  searchByTechVersion(
    tech: string,
    version: string
  ): Array<{ slug: string; content: string; url: string }> {
    const query = this.db.prepare(
      "SELECT slug, content, url FROM doc_pages WHERE tech = ? AND version = ? ORDER BY slug ASC"
    );
    return query.all(tech, version) as Array<{ slug: string; content: string; url: string }>;
  }

  /**
   * Chunk-level search: BM25 over heading+content (heading weighted 3x),
   * fused with trust weighting (official 1.0, third-party 0.75). Returns the
   * best chunks, not whole pages.
   */
  search(
    queryText: string,
    options?: { tech?: string; version?: string; limit?: number }
  ): DocSearchHit[] {
    const limit = Math.max(1, Math.min(50, options?.limit ?? 8));

    if (this.ftsAvailable) {
      const match = buildFtsMatchQuery(queryText);
      if (match) {
        try {
          const conditions = ["doc_chunks_fts MATCH ?"];
          const params: SQLInputValue[] = [match];
          if (options?.tech) {
            conditions.push("c.tech = ?");
            params.push(options.tech);
          }
          if (options?.version) {
            conditions.push("c.version = ?");
            params.push(options.version);
          }
          params.push(limit * 3);

          const sql = `SELECT c.tech, c.version, c.slug, c.url, c.trust, c.heading, c.content,
              bm25(doc_chunks_fts, 3.0, 1.0) AS fts_rank
            FROM doc_chunks_fts JOIN doc_chunks c ON c.rowid = doc_chunks_fts.rowid
            WHERE ${conditions.join(" AND ")}
            ORDER BY fts_rank ASC LIMIT ?`;
          const rows = rowsOf<{
            tech: string;
            version: string;
            slug: string;
            url: string;
            trust: string;
            heading: string;
            content: string;
            fts_rank: number;
          }>(this.db.prepare(sql), ...params);

          if (rows.length === 0) return [];
          const ranks = rows.map((r) => r.fts_rank);
          const best = Math.min(...ranks);
          const worst = Math.max(...ranks);
          const span = Math.max(1e-9, worst - best);

          return rows
            .map((row) => {
              const relevance = rows.length === 1 ? 1 : (worst - row.fts_rank) / span;
              const trustWeight = row.trust === "official" ? 1.0 : 0.75;
              return { row, score: relevance * trustWeight };
            })
            .sort((a, b) => b.score - a.score)
            .slice(0, limit)
            .map(({ row, score }) => ({
              tech: row.tech,
              version: row.version,
              slug: row.slug,
              url: row.url,
              trust: row.trust,
              heading: row.heading,
              content: row.content,
              score: Math.round(score * 1000) / 1000
            }));
        } catch (error) {
          // fall through to LIKE
          noteSuppressedError("docs-index-store.search", error, "probe");
        }
      }
    }

    return this.likeSearch(queryText, options, limit);
  }

  private likeSearch(
    queryText: string,
    options: { tech?: string; version?: string } | undefined,
    limit: number
  ): DocSearchHit[] {
    const conditions = ["(content LIKE ? OR heading LIKE ?)"];
    const params: SQLInputValue[] = [`%${queryText}%`, `%${queryText}%`];
    if (options?.tech) {
      conditions.push("tech = ?");
      params.push(options.tech);
    }
    if (options?.version) {
      conditions.push("version = ?");
      params.push(options.version);
    }
    params.push(limit);
    const rows = rowsOf<Omit<DocSearchHit, "score">>(
      this.db.prepare(
        `SELECT tech, version, slug, url, trust, heading, content FROM doc_chunks
         WHERE ${conditions.join(" AND ")} ORDER BY (trust = 'official') DESC LIMIT ?`
      ),
      ...params
    );
    return rows.map((row) => ({ ...row, score: 0 }));
  }

  close(): void {
    this.db.close();
  }

  private replacePageChunks(page: FetchedDocPage): void {
    this.deleteChunks(page.tech, page.version, page.slug);
    const chunks = chunkDocMarkdown(page.content);
    const insert = this.db.prepare(
      `INSERT INTO doc_chunks (tech, version, slug, url, trust, heading, content, chunk_index)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const chunk of chunks) {
      insert.run(
        page.tech,
        page.version,
        page.slug,
        page.url,
        page.trust,
        chunk.heading,
        chunk.content,
        chunk.index
      );
    }
  }

  private deleteChunks(tech: string, version: string, slug: string): void {
    this.db
      .prepare("DELETE FROM doc_chunks WHERE tech = ? AND version = ? AND slug = ?")
      .run(tech, version, slug);
  }

  private initialize(): void {
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(
      `
      CREATE TABLE IF NOT EXISTS doc_pages (
        tech TEXT NOT NULL,
        version TEXT NOT NULL,
        slug TEXT NOT NULL,
        url TEXT NOT NULL,
        trust TEXT NOT NULL,
        content TEXT NOT NULL,
        fetched_at INTEGER NOT NULL,
        PRIMARY KEY (tech, version, slug)
      );
      `
    );
    // Migrate existing databases: add conditional-fetch columns if missing.
    for (const column of ["content_hash TEXT", "etag TEXT"]) {
      try {
        this.db.exec(`ALTER TABLE doc_pages ADD COLUMN ${column};`);
      } catch (error) {
        // column already exists
        noteSuppressedError("docs-index-store.initialize", error, "probe");
      }
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS doc_chunks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tech TEXT NOT NULL,
        version TEXT NOT NULL,
        slug TEXT NOT NULL,
        url TEXT NOT NULL,
        trust TEXT NOT NULL,
        heading TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        chunk_index INTEGER NOT NULL
      );
    `);
    this.db.exec(
      `CREATE INDEX IF NOT EXISTS idx_doc_chunks_page ON doc_chunks(tech, version, slug);`
    );

    try {
      this.db.exec("PRAGMA recursive_triggers = ON;");
      this.db.exec(`
        CREATE VIRTUAL TABLE IF NOT EXISTS doc_chunks_fts USING fts5(
          heading, content,
          content='doc_chunks', content_rowid='id',
          tokenize='porter unicode61'
        );
      `);
      this.db.exec(`
        CREATE TRIGGER IF NOT EXISTS doc_chunks_fts_ai AFTER INSERT ON doc_chunks BEGIN
          INSERT INTO doc_chunks_fts(rowid, heading, content)
          VALUES (new.id, new.heading, new.content);
        END;
      `);
      this.db.exec(`
        CREATE TRIGGER IF NOT EXISTS doc_chunks_fts_ad AFTER DELETE ON doc_chunks BEGIN
          INSERT INTO doc_chunks_fts(doc_chunks_fts, rowid, heading, content)
          VALUES ('delete', old.id, old.heading, old.content);
        END;
      `);
      this.ftsAvailable = true;
    } catch {
      this.ftsAvailable = false;
    }
  }
}
