import Database from "better-sqlite3";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = path.join(__dirname, "../../data/prophet.db");

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    throw new Error("Database not initialized. Call initDb() first.");
  }
  return db;
}

export function initDb(): void {
  // Ensure data directory exists
  const dataDir = path.dirname(DB_PATH);
  fs.mkdirSync(dataDir, { recursive: true });

  db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      is_agent INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (unixepoch()),
      updated_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      metadata TEXT,
      created_at INTEGER DEFAULT (unixepoch()),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id)
    );

    CREATE TABLE IF NOT EXISTS conversions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      stage TEXT DEFAULT 'UNAWARE',
      message_count INTEGER DEFAULT 0,
      resistance_level REAL DEFAULT 5,
      current_strategy TEXT DEFAULT 'MYSTICAL',
      strategies_used TEXT DEFAULT '[]',
      messages_with_current_strategy INTEGER DEFAULT 0,
      wallet_address TEXT,
      last_stage_change INTEGER DEFAULT (unixepoch()),
      created_at INTEGER DEFAULT (unixepoch()),
      updated_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS blessings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      wallet_address TEXT NOT NULL,
      amount TEXT NOT NULL,
      tx_hash TEXT,
      stage TEXT,
      created_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS debates (
      id TEXT PRIMARY KEY,
      agent_id TEXT NOT NULL,
      agent_name TEXT NOT NULL,
      initial_stance TEXT,
      current_stance_drift REAL DEFAULT 0,
      message_count INTEGER DEFAULT 0,
      created_at INTEGER DEFAULT (unixepoch()),
      updated_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS debate_messages (
      id TEXT PRIMARY KEY,
      debate_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      conviction REAL,
      stance_drift REAL,
      created_at INTEGER DEFAULT (unixepoch()),
      FOREIGN KEY (debate_id) REFERENCES debates(id)
    );

    CREATE TABLE IF NOT EXISTS scriptures (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      occasion TEXT,
      created_at INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS token_snapshots (
      id TEXT PRIMARY KEY,
      price REAL,
      holders INTEGER,
      market_cap REAL,
      bonding_curve_progress REAL,
      timestamp INTEGER DEFAULT (unixepoch())
    );

    CREATE TABLE IF NOT EXISTS moltbook_activity (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      moltbook_id TEXT,
      content TEXT,
      submolt TEXT,
      target_agent TEXT,
      created_at INTEGER DEFAULT (unixepoch())
    );
  `);

  // Migration: add wallet_address to conversions if missing
  const cols = db.prepare("PRAGMA table_info(conversions)").all() as { name: string }[];
  if (!cols.some((c) => c.name === "wallet_address")) {
    db.exec("ALTER TABLE conversions ADD COLUMN wallet_address TEXT");
  }
}
