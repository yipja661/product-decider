import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import type {
  DecisionRun,
  FeedbackEvent,
  Memory,
  MemoryKind,
  MemorySource,
  RawMessage,
} from "./types.js";

let dbInstance: Database.Database | null = null;

export function getDb(databasePath = config.databasePath): Database.Database {
  if (dbInstance) return dbInstance;

  const dir = path.dirname(databasePath);
  fs.mkdirSync(dir, { recursive: true });

  const db = new Database(databasePath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  dbInstance = db;
  return db;
}

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memories (
      id TEXT PRIMARY KEY,
      source TEXT NOT NULL CHECK (source IN ('slack', 'markdown', 'feedback')),
      kind TEXT NOT NULL CHECK (kind IN ('opinion', 'principle', 'style', 'fact')),
      content TEXT NOT NULL,
      context TEXT,
      confidence REAL NOT NULL DEFAULT 0.7,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS raw_messages (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL,
      ts TEXT NOT NULL,
      thread_ts TEXT,
      user_id TEXT NOT NULL,
      text TEXT NOT NULL,
      permalink TEXT,
      created_at TEXT NOT NULL,
      extracted_at TEXT,
      UNIQUE (channel_id, ts)
    );
  `);

  // Grandfather rows only if Slack extraction already ran once (memories exist).
  if (ensureColumn(db, "raw_messages", "extracted_at", "TEXT")) {
    const slackMemories = db
      .prepare(`SELECT COUNT(*) AS c FROM memories WHERE source = 'slack'`)
      .get() as { c: number };
    if (slackMemories.c > 0) {
      db.prepare(
        `UPDATE raw_messages
         SET extracted_at = created_at
         WHERE extracted_at IS NULL`,
      ).run();
    }
  }

  db.exec(`

    CREATE TABLE IF NOT EXISTS decision_runs (
      id TEXT PRIMARY KEY,
      quiet_channel_id TEXT NOT NULL,
      quiet_message_ts TEXT NOT NULL,
      target_permalink TEXT NOT NULL,
      target_channel_id TEXT,
      target_thread_ts TEXT,
      prompt_snapshot TEXT NOT NULL,
      model_output TEXT NOT NULL,
      actual_response TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feedback_events (
      id TEXT PRIMARY KEY,
      decision_run_id TEXT NOT NULL REFERENCES decision_runs(id),
      quiet_channel_id TEXT NOT NULL,
      quiet_thread_ts TEXT NOT NULL,
      slack_message_ts TEXT NOT NULL,
      user_id TEXT NOT NULL,
      message_text TEXT NOT NULL,
      event_payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (quiet_channel_id, slack_message_ts)
    );

    CREATE INDEX IF NOT EXISTS decision_runs_quiet_thread_idx
      ON decision_runs (quiet_channel_id, quiet_message_ts, created_at DESC);

    CREATE INDEX IF NOT EXISTS feedback_events_decision_run_idx
      ON feedback_events (decision_run_id, created_at);

    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
      content,
      kind,
      context,
      content='memories',
      content_rowid='rowid'
    );

    CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
      INSERT INTO memories_fts(rowid, content, kind, context)
      VALUES (new.rowid, new.content, new.kind, coalesce(new.context, ''));
    END;

    CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, content, kind, context)
      VALUES ('delete', old.rowid, old.content, old.kind, coalesce(old.context, ''));
    END;

    CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, content, kind, context)
      VALUES ('delete', old.rowid, old.content, old.kind, coalesce(old.context, ''));
      INSERT INTO memories_fts(rowid, content, kind, context)
      VALUES (new.rowid, new.content, new.kind, coalesce(new.context, ''));
    END;
  `);
}

function ensureColumn(
  db: Database.Database,
  table: string,
  column: string,
  definition: string,
): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (columns.some((col) => col.name === column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

function mapRawMessage(row: Record<string, unknown>): RawMessage {
  return {
    id: String(row.id),
    channelId: String(row.channel_id),
    ts: String(row.ts),
    threadTs: row.thread_ts == null ? null : String(row.thread_ts),
    userId: String(row.user_id),
    text: String(row.text),
    permalink: row.permalink == null ? null : String(row.permalink),
    createdAt: String(row.created_at),
    extractedAt: row.extracted_at == null ? null : String(row.extracted_at),
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function mapMemory(row: Record<string, unknown>): Memory {
  return {
    id: String(row.id),
    source: row.source as MemorySource,
    kind: row.kind as MemoryKind,
    content: String(row.content),
    context: row.context == null ? null : String(row.context),
    confidence: Number(row.confidence),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapDecisionRun(row: Record<string, unknown>): DecisionRun {
  return {
    id: String(row.id),
    quietChannelId: String(row.quiet_channel_id),
    quietMessageTs: String(row.quiet_message_ts),
    targetPermalink: String(row.target_permalink),
    targetChannelId:
      row.target_channel_id == null ? null : String(row.target_channel_id),
    targetThreadTs:
      row.target_thread_ts == null ? null : String(row.target_thread_ts),
    promptSnapshot: String(row.prompt_snapshot),
    modelOutput: String(row.model_output),
    actualResponse:
      row.actual_response == null ? null : String(row.actual_response),
    createdAt: String(row.created_at),
  };
}

function mapFeedbackEvent(row: Record<string, unknown>): FeedbackEvent {
  return {
    id: String(row.id),
    decisionRunId: String(row.decision_run_id),
    quietChannelId: String(row.quiet_channel_id),
    quietThreadTs: String(row.quiet_thread_ts),
    slackMessageTs: String(row.slack_message_ts),
    userId: String(row.user_id),
    messageText: String(row.message_text),
    eventPayload: String(row.event_payload),
    createdAt: String(row.created_at),
  };
}

export function upsertMemory(input: {
  id?: string;
  source: MemorySource;
  kind: MemoryKind;
  content: string;
  context?: string | null;
  confidence?: number;
}): Memory {
  const db = getDb();
  const timestamp = nowIso();
  const id = input.id ?? newId("mem");
  const confidence = input.confidence ?? 0.7;
  const context = input.context ?? null;

  const existing = db
    .prepare(
      `SELECT id FROM memories
       WHERE source = ? AND kind = ? AND content = ? AND ifnull(context, '') = ifnull(?, '')`,
    )
    .get(input.source, input.kind, input.content, context) as
    | { id: string }
    | undefined;

  if (existing) {
    db.prepare(
      `UPDATE memories
       SET confidence = ?, updated_at = ?
       WHERE id = ?`,
    ).run(confidence, timestamp, existing.id);
    return getMemory(existing.id)!;
  }

  db.prepare(
    `INSERT INTO memories (id, source, kind, content, context, confidence, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.source,
    input.kind,
    input.content,
    context,
    confidence,
    timestamp,
    timestamp,
  );

  return getMemory(id)!;
}

export function getMemory(id: string): Memory | null {
  const row = getDb().prepare(`SELECT * FROM memories WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapMemory(row) : null;
}

export function listMemories(limit = 500): Memory[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM memories
       ORDER BY confidence DESC, updated_at DESC
       LIMIT ?`,
    )
    .all(limit) as Record<string, unknown>[];
  return rows.map(mapMemory);
}

export function searchMemories(query: string, limit = 12): Memory[] {
  const db = getDb();
  const terms = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((term) => term.length > 2)
    .slice(0, 12);

  if (terms.length === 0) {
    return listMemories(limit);
  }

  const matchQuery = terms.map((term) => `"${term.replace(/"/g, "")}"*`).join(" OR ");

  try {
    const rows = db
      .prepare(
        `SELECT m.*
         FROM memories_fts f
         JOIN memories m ON m.rowid = f.rowid
         WHERE memories_fts MATCH ?
         ORDER BY bm25(memories_fts), m.confidence DESC
         LIMIT ?`,
      )
      .all(matchQuery, limit) as Record<string, unknown>[];
    if (rows.length > 0) return rows.map(mapMemory);
  } catch {
    // Fall through to LIKE search if FTS query is invalid.
  }

  const like = `%${terms[0]}%`;
  const rows = db
    .prepare(
      `SELECT * FROM memories
       WHERE lower(content) LIKE ? OR lower(ifnull(context, '')) LIKE ?
       ORDER BY confidence DESC, updated_at DESC
       LIMIT ?`,
    )
    .all(like, like, limit) as Record<string, unknown>[];
  return rows.map(mapMemory);
}

export type UpsertRawMessageResult = {
  message: RawMessage;
  isNew: boolean;
  textChanged: boolean;
};

export function upsertRawMessage(input: {
  channelId: string;
  ts: string;
  threadTs?: string | null;
  userId: string;
  text: string;
  permalink?: string | null;
}): UpsertRawMessageResult {
  const db = getDb();
  const id = `${input.channelId}:${input.ts}`;
  const existing = db
    .prepare(`SELECT * FROM raw_messages WHERE channel_id = ? AND ts = ?`)
    .get(input.channelId, input.ts) as Record<string, unknown> | undefined;

  if (existing) {
    const textChanged = String(existing.text) !== input.text;
    db.prepare(
      `UPDATE raw_messages
       SET thread_ts = ?, text = ?, permalink = ?,
           extracted_at = CASE WHEN ? THEN NULL ELSE extracted_at END
       WHERE channel_id = ? AND ts = ?`,
    ).run(
      input.threadTs ?? null,
      input.text,
      input.permalink ?? null,
      textChanged ? 1 : 0,
      input.channelId,
      input.ts,
    );
    const row = db.prepare(`SELECT * FROM raw_messages WHERE id = ?`).get(id) as Record<
      string,
      unknown
    >;
    return { message: mapRawMessage(row), isNew: false, textChanged };
  }

  const createdAt = nowIso();
  db.prepare(
    `INSERT INTO raw_messages (
      id, channel_id, ts, thread_ts, user_id, text, permalink, created_at, extracted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  ).run(
    id,
    input.channelId,
    input.ts,
    input.threadTs ?? null,
    input.userId,
    input.text,
    input.permalink ?? null,
    createdAt,
  );

  const row = db.prepare(`SELECT * FROM raw_messages WHERE id = ?`).get(id) as Record<
    string,
    unknown
  >;
  return { message: mapRawMessage(row), isNew: true, textChanged: false };
}

export function listRawMessages(limit = 5000): RawMessage[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM raw_messages
       ORDER BY ts DESC
       LIMIT ?`,
    )
    .all(limit) as Record<string, unknown>[];

  return rows.map(mapRawMessage);
}

export function listUnextractedRawMessages(options?: {
  oldestTs?: number;
  channelIds?: string[];
  limit?: number;
}): RawMessage[] {
  const limit = options?.limit ?? 5000;
  const channelIds = options?.channelIds?.filter(Boolean) ?? [];
  const params: unknown[] = [];
  const clauses: string[] = ["extracted_at IS NULL"];

  if (options?.oldestTs != null) {
    clauses.push("CAST(ts AS REAL) >= ?");
    params.push(options.oldestTs);
  }

  if (channelIds.length > 0) {
    clauses.push(`channel_id IN (${channelIds.map(() => "?").join(", ")})`);
    params.push(...channelIds);
  }

  params.push(limit);
  const rows = getDb()
    .prepare(
      `SELECT * FROM raw_messages
       WHERE ${clauses.join(" AND ")}
       ORDER BY ts DESC
       LIMIT ?`,
    )
    .all(...params) as Record<string, unknown>[];

  return rows.map(mapRawMessage);
}

export function markRawMessagesExtracted(ids: string[]): void {
  if (ids.length === 0) return;
  const db = getDb();
  const timestamp = nowIso();
  const update = db.prepare(
    `UPDATE raw_messages SET extracted_at = ? WHERE id = ?`,
  );
  const tx = db.transaction((messageIds: string[]) => {
    for (const id of messageIds) {
      update.run(timestamp, id);
    }
  });
  tx(ids);
}

export type RawMessageWatermark = {
  newestTs: string | null;
  oldestTs: string | null;
  count: number;
};

export function getRawMessageWatermark(channelIds?: string[]): RawMessageWatermark {
  const ids = channelIds?.filter(Boolean) ?? [];
  const db = getDb();

  if (ids.length === 0) {
    const row = db
      .prepare(
        `SELECT MAX(ts) AS newest_ts, MIN(ts) AS oldest_ts, COUNT(*) AS count
         FROM raw_messages`,
      )
      .get() as {
      newest_ts: string | null;
      oldest_ts: string | null;
      count: number;
    };
    return {
      newestTs: row.newest_ts,
      oldestTs: row.oldest_ts,
      count: row.count,
    };
  }

  const row = db
    .prepare(
      `SELECT MAX(ts) AS newest_ts, MIN(ts) AS oldest_ts, COUNT(*) AS count
       FROM raw_messages
       WHERE channel_id IN (${ids.map(() => "?").join(", ")})`,
    )
    .get(...ids) as {
    newest_ts: string | null;
    oldest_ts: string | null;
    count: number;
  };

  return {
    newestTs: row.newest_ts,
    oldestTs: row.oldest_ts,
    count: row.count,
  };
}

export function createDecisionRun(input: {
  quietChannelId: string;
  quietMessageTs: string;
  targetPermalink: string;
  targetChannelId?: string | null;
  targetThreadTs?: string | null;
  promptSnapshot: string;
  modelOutput: string;
}): DecisionRun {
  const db = getDb();
  const id = newId("run");
  const createdAt = nowIso();

  db.prepare(
    `INSERT INTO decision_runs (
      id, quiet_channel_id, quiet_message_ts, target_permalink,
      target_channel_id, target_thread_ts, prompt_snapshot, model_output,
      actual_response, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).run(
    id,
    input.quietChannelId,
    input.quietMessageTs,
    input.targetPermalink,
    input.targetChannelId ?? null,
    input.targetThreadTs ?? null,
    input.promptSnapshot,
    input.modelOutput,
    createdAt,
  );

  return {
    id,
    quietChannelId: input.quietChannelId,
    quietMessageTs: input.quietMessageTs,
    targetPermalink: input.targetPermalink,
    targetChannelId: input.targetChannelId ?? null,
    targetThreadTs: input.targetThreadTs ?? null,
    promptSnapshot: input.promptSnapshot,
    modelOutput: input.modelOutput,
    actualResponse: null,
    createdAt,
  };
}

export function findDecisionRunForQuietThread(
  quietChannelId: string,
  quietThreadTs: string,
): DecisionRun | null {
  const row = getDb()
    .prepare(
      `SELECT * FROM decision_runs
       WHERE quiet_channel_id = ? AND quiet_message_ts = ?
       ORDER BY created_at DESC
       LIMIT 1`,
    )
    .get(quietChannelId, quietThreadTs) as
    | Record<string, unknown>
    | undefined;

  return row ? mapDecisionRun(row) : null;
}

export function createFeedbackEvent(input: {
  decisionRunId: string;
  quietChannelId: string;
  quietThreadTs: string;
  slackMessageTs: string;
  userId: string;
  messageText: string;
  eventPayload: string;
}): FeedbackEvent {
  const db = getDb();
  const id = newId("feedback");
  const createdAt = nowIso();

  db.prepare(
    `INSERT INTO feedback_events (
      id, decision_run_id, quiet_channel_id, quiet_thread_ts,
      slack_message_ts, user_id, message_text, event_payload, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (quiet_channel_id, slack_message_ts) DO NOTHING`,
  ).run(
    id,
    input.decisionRunId,
    input.quietChannelId,
    input.quietThreadTs,
    input.slackMessageTs,
    input.userId,
    input.messageText,
    input.eventPayload,
    createdAt,
  );

  const row = db
    .prepare(
      `SELECT * FROM feedback_events
       WHERE quiet_channel_id = ? AND slack_message_ts = ?`,
    )
    .get(input.quietChannelId, input.slackMessageTs) as Record<string, unknown>;

  return mapFeedbackEvent(row);
}

export function listFeedbackEvents(limit = 50): FeedbackEvent[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM feedback_events
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .all(limit) as Record<string, unknown>[];

  return rows.map(mapFeedbackEvent);
}

export function countMemories(): number {
  const row = getDb().prepare(`SELECT COUNT(*) AS c FROM memories`).get() as {
    c: number;
  };
  return row.c;
}
