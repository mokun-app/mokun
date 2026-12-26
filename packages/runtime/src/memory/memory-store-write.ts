/** The statements that create a memory record and change its fields. */

import type { DatabaseSync, SQLInputValue } from "node:sqlite";

import type { CreateMemoryInput, MemoryRecord, UpdateMemoryInput } from "./types.js";
import { generateMemoryId, normalizeMemoryTags } from "./memory-store-schema.js";

/** Create a new memory record */
export function insertMemoryRecord(db: DatabaseSync, input: CreateMemoryInput): MemoryRecord {
  const now = Date.now();
  const id = generateMemoryId();
  const confidence = input.confidence ?? (input.source === "user" ? 1.0 : 0.7);
  const source = input.source ?? "agent-tool";
  const createdAt =
    typeof input.createdAt === "number" && Number.isFinite(input.createdAt) && input.createdAt > 0
      ? Math.min(input.createdAt, now)
      : now;
  const validFrom =
    typeof input.validFrom === "number" &&
    Number.isFinite(input.validFrom) &&
    input.validFrom > 0 &&
    input.validFrom <= now
      ? input.validFrom
      : undefined;

  const statement = db.prepare(
    `INSERT INTO memories (id, workspace_hash, session_id, category, topic, content, confidence, source, last_validated_at, created_at, supersedes, tags, session_id_ref, state, valid_from, outside_content) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, ?)`
  );

  statement.run(
    id,
    input.workspaceHash,
    input.sessionId,
    input.category,
    input.topic,
    input.content,
    confidence,
    source,
    now,
    createdAt,
    input.supersedes ?? null,
    JSON.stringify(normalizeMemoryTags(input.tags ?? [])),
    input.sessionId,
    validFrom ?? null,
    input.fromOutsideContent === true ? 1 : 0
  );

  const record: MemoryRecord = {
    id,
    workspaceHash: input.workspaceHash,
    sessionId: input.sessionId,
    category: input.category,
    topic: input.topic,
    content: input.content,
    confidence,
    source,
    lastValidatedAt: now,
    createdAt,
    supersedes: input.supersedes,
    tags: normalizeMemoryTags(input.tags ?? []),
    sessionIdRef: input.sessionId,
    state: "live",
    deletedAt: undefined,
    ...(validFrom !== undefined ? { validFrom } : {}),
    ...(input.fromOutsideContent === true ? { fromOutsideContent: true } : {})
  };
  return record;
}

/** Writes the fields the update names; false when it names none. */
export function writeMemoryFields(db: DatabaseSync, input: UpdateMemoryInput): boolean {
  const updates: string[] = [];
  const params: SQLInputValue[] = [];

  if (input.topic !== undefined) {
    updates.push("topic = ?");
    params.push(input.topic);
  }

  if (input.content !== undefined) {
    updates.push("content = ?");
    params.push(input.content);
  }

  if (input.confidence !== undefined) {
    updates.push("confidence = ?");
    params.push(input.confidence);
  }

  if (input.tags !== undefined) {
    updates.push("tags = ?");
    params.push(JSON.stringify(normalizeMemoryTags(input.tags)));
  }

  if (updates.length === 0) {
    return false;
  }

  updates.push("last_validated_at = ?");
  params.push(Date.now());
  params.push(input.id);

  const sql = `UPDATE memories SET ${updates.join(", ")} WHERE id = ?`;
  db.prepare(sql).run(...params);
  return true;
}
