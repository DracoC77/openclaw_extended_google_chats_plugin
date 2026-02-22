/**
 * SQLite database for message history, state, and auth tokens.
 *
 * Uses better-sqlite3 for synchronous, fast access.
 */

import Database from "better-sqlite3";
import { mkdirSync } from "fs";
import { dirname } from "path";
import { config } from "./config";

export interface StoredMessage {
  id: string;
  sender_name: string;
  sender_email: string;
  text: string;
  created_at: string;
  fetched_at: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    sender_name TEXT NOT NULL,
    sender_email TEXT DEFAULT '',
    text TEXT NOT NULL,
    created_at TEXT NOT NULL,
    fetched_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);

CREATE TABLE IF NOT EXISTS state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
`;

export class ChatDatabase {
  private db: Database.Database;

  constructor(dbPath?: string) {
    const path = dbPath || config.dbPath;
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(SCHEMA);
  }

  // -- messages --

  upsertMessages(messages: Omit<StoredMessage, "fetched_at">[]): number {
    const now = new Date().toISOString();
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO messages (id, sender_name, sender_email, text, created_at, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    let inserted = 0;
    const tx = this.db.transaction(() => {
      for (const msg of messages) {
        const result = stmt.run(
          msg.id,
          msg.sender_name,
          msg.sender_email || "",
          msg.text,
          msg.created_at,
          now
        );
        inserted += result.changes;
      }
    });
    tx();
    return inserted;
  }

  getMessages(opts?: {
    since?: string;
    limit?: number;
    sender?: string;
  }): StoredMessage[] {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (opts?.since) {
      clauses.push("created_at > ?");
      params.push(opts.since);
    }
    if (opts?.sender) {
      clauses.push("sender_name LIKE ?");
      params.push(`%${opts.sender}%`);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const limit = opts?.limit || 100;
    params.push(limit);

    return this.db
      .prepare(
        `SELECT * FROM messages ${where} ORDER BY created_at ASC LIMIT ?`
      )
      .all(...params) as StoredMessage[];
  }

  getUnreadMessages(): StoredMessage[] {
    const marker = this.getState("read_marker");
    if (marker) {
      return this.getMessages({ since: marker, limit: 500 });
    }
    return this.getMessages({ limit: 50 });
  }

  markRead(timestamp?: string): string {
    const ts = timestamp || new Date().toISOString();
    this.setState("read_marker", ts);
    return ts;
  }

  messageCount(): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM messages")
      .get() as { cnt: number };
    return row.cnt;
  }

  latestMessageTime(): string | null {
    const row = this.db
      .prepare(
        "SELECT created_at FROM messages ORDER BY created_at DESC LIMIT 1"
      )
      .get() as { created_at: string } | undefined;
    return row?.created_at ?? null;
  }

  unreadCount(): number {
    const marker = this.getState("read_marker");
    let row: { cnt: number };
    if (marker) {
      row = this.db
        .prepare("SELECT COUNT(*) AS cnt FROM messages WHERE created_at > ?")
        .get(marker) as { cnt: number };
    } else {
      row = this.db
        .prepare("SELECT COUNT(*) AS cnt FROM messages")
        .get() as { cnt: number };
    }
    return row.cnt;
  }

  // -- key-value state --

  getState(key: string): string | null {
    const row = this.db
      .prepare("SELECT value FROM state WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setState(key: string, value: string): void {
    this.db
      .prepare("INSERT OR REPLACE INTO state (key, value) VALUES (?, ?)")
      .run(key, value);
  }

  // -- auth tokens --

  getAuth(key: string): string | null {
    const row = this.db
      .prepare("SELECT value FROM auth WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setAuth(key: string, value: string): void {
    this.db
      .prepare("INSERT OR REPLACE INTO auth (key, value) VALUES (?, ?)")
      .run(key, value);
  }
}
