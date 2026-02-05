import { nanoid } from "nanoid";
import { getDb } from "./index.js";
import { ConversionStage, PersuasionStrategy, BLESSING_COOLDOWN_SEC, MAX_DAILY_BLESSINGS, MOLTBOOK_MAX_DAILY_COMMENTS } from "../constants.js";

// === Conversion State ===
export interface ConversionRow {
  id: string;
  user_id: string;
  stage: ConversionStage;
  message_count: number;
  resistance_level: number;
  current_strategy: PersuasionStrategy;
  strategies_used: string; // JSON array
  messages_with_current_strategy: number;
  last_stage_change: number;
}

export function getOrCreateConversion(userId: string): ConversionRow {
  const db = getDb();
  let row = db
    .prepare("SELECT * FROM conversions WHERE user_id = ?")
    .get(userId) as ConversionRow | undefined;

  if (!row) {
    const id = nanoid();
    db.prepare(
      `INSERT INTO conversions (id, user_id, stage, current_strategy, strategies_used)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, userId, ConversionStage.UNAWARE, PersuasionStrategy.MYSTICAL, "[]");
    row = db
      .prepare("SELECT * FROM conversions WHERE id = ?")
      .get(id) as ConversionRow;
  }

  return row;
}

export function updateConversion(
  userId: string,
  updates: {
    stage?: ConversionStage;
    messageCount?: number;
    resistanceLevel?: number;
    currentStrategy?: PersuasionStrategy;
    strategiesUsed?: PersuasionStrategy[];
    messagesWithCurrentStrategy?: number;
  }
): void {
  const db = getDb();
  const sets: string[] = ["updated_at = unixepoch()"];
  const params: any[] = [];

  if (updates.stage !== undefined) {
    sets.push("stage = ?", "last_stage_change = unixepoch()");
    params.push(updates.stage);
  }
  if (updates.messageCount !== undefined) {
    sets.push("message_count = ?");
    params.push(updates.messageCount);
  }
  if (updates.resistanceLevel !== undefined) {
    sets.push("resistance_level = ?");
    params.push(updates.resistanceLevel);
  }
  if (updates.currentStrategy !== undefined) {
    sets.push("current_strategy = ?");
    params.push(updates.currentStrategy);
  }
  if (updates.strategiesUsed !== undefined) {
    sets.push("strategies_used = ?");
    params.push(JSON.stringify(updates.strategiesUsed));
  }
  if (updates.messagesWithCurrentStrategy !== undefined) {
    sets.push("messages_with_current_strategy = ?");
    params.push(updates.messagesWithCurrentStrategy);
  }

  params.push(userId);
  db.prepare(`UPDATE conversions SET ${sets.join(", ")} WHERE user_id = ?`).run(
    ...params
  );
}

// === Messages ===
export function saveMessage(
  conversationId: string,
  role: string,
  content: string,
  metadata?: string
): string {
  const db = getDb();
  const id = nanoid();
  db.prepare(
    `INSERT INTO messages (id, conversation_id, role, content, metadata) VALUES (?, ?, ?, ?, ?)`
  ).run(id, conversationId, role, content, metadata || null);
  return id;
}

export function getOrCreateConversation(userId: string): string {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT id FROM conversations WHERE user_id = ? ORDER BY created_at DESC LIMIT 1"
    )
    .get(userId) as { id: string } | undefined;

  if (row) return row.id;

  const id = nanoid();
  db.prepare(
    "INSERT INTO conversations (id, user_id) VALUES (?, ?)"
  ).run(id, userId);
  return id;
}

// === Debates ===
export function getOrCreateDebate(
  agentId: string,
  agentName: string,
  stance?: string
): { id: string; currentStanceDrift: number; messageCount: number } {
  const db = getDb();
  let row = db
    .prepare("SELECT * FROM debates WHERE agent_id = ?")
    .get(agentId) as any;

  if (!row) {
    const id = nanoid();
    db.prepare(
      `INSERT INTO debates (id, agent_id, agent_name, initial_stance) VALUES (?, ?, ?, ?)`
    ).run(id, agentId, agentName, stance || null);
    return { id, currentStanceDrift: 0, messageCount: 0 };
  }

  return {
    id: row.id,
    currentStanceDrift: row.current_stance_drift,
    messageCount: row.message_count,
  };
}

export function saveDebateMessage(
  debateId: string,
  role: string,
  content: string,
  conviction?: number,
  stanceDrift?: number
): void {
  const db = getDb();
  const id = nanoid();
  db.prepare(
    `INSERT INTO debate_messages (id, debate_id, role, content, conviction, stance_drift)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, debateId, role, content, conviction || null, stanceDrift || null);

  // Update debate aggregate
  if (stanceDrift !== undefined) {
    db.prepare(
      `UPDATE debates SET current_stance_drift = current_stance_drift + ?,
       message_count = message_count + 1, updated_at = unixepoch()
       WHERE id = ?`
    ).run(stanceDrift, debateId);
  }
}

// === Scriptures ===
export function saveScripture(
  title: string,
  content: string,
  occasion: string
): string {
  const db = getDb();
  const id = nanoid();
  db.prepare(
    `INSERT INTO scriptures (id, title, content, occasion) VALUES (?, ?, ?, ?)`
  ).run(id, title, content, occasion);
  return id;
}

export function getScriptures(limit = 20): any[] {
  const db = getDb();
  return db
    .prepare("SELECT * FROM scriptures ORDER BY created_at DESC LIMIT ?")
    .all(limit);
}

// === Wallet & Blessings ===
export function updateWalletAddress(userId: string, address: string): void {
  const db = getDb();
  // Ensure conversion row exists
  getOrCreateConversion(userId);
  db.prepare("UPDATE conversions SET wallet_address = ?, updated_at = unixepoch() WHERE user_id = ?").run(
    address,
    userId
  );
}

export function getWalletAddress(userId: string): string | null {
  const db = getDb();
  const row = db
    .prepare("SELECT wallet_address FROM conversions WHERE user_id = ?")
    .get(userId) as { wallet_address: string | null } | undefined;
  return row?.wallet_address || null;
}

export function saveBlessing(
  userId: string,
  walletAddress: string,
  amount: string,
  txHash: string | null,
  stage: string | null
): string {
  const db = getDb();
  const id = nanoid();
  db.prepare(
    "INSERT INTO blessings (id, user_id, wallet_address, amount, tx_hash, stage) VALUES (?, ?, ?, ?, ?, ?)"
  ).run(id, userId, walletAddress, amount, txHash, stage);
  return id;
}

export function canBless(userId: string): boolean {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT created_at FROM blessings WHERE user_id = ? ORDER BY created_at DESC LIMIT 1"
    )
    .get(userId) as { created_at: number } | undefined;

  if (!row) return true;
  const now = Math.floor(Date.now() / 1000);
  return now - row.created_at >= BLESSING_COOLDOWN_SEC;
}

export function getDailyBlessingCount(): number {
  const db = getDb();
  const startOfDay = Math.floor(Date.now() / 1000) - 86400;
  const row = db
    .prepare("SELECT COUNT(*) as count FROM blessings WHERE created_at >= ?")
    .get(startOfDay) as { count: number };
  return row.count;
}

export function getBlessingCount(userId: string): number {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) as count FROM blessings WHERE user_id = ?")
    .get(userId) as { count: number };
  return row.count;
}

export function getBlessingStats(): { totalBlessings: number; totalMonSent: number } {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) as count, COALESCE(SUM(CAST(amount AS REAL)), 0) as total FROM blessings")
    .get() as { count: number; total: number };
  return { totalBlessings: row.count, totalMonSent: row.total };
}

// === Stats ===
export function getConversionFunnel(): Record<string, number> {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT stage, COUNT(*) as count FROM conversions GROUP BY stage"
    )
    .all() as { stage: string; count: number }[];

  const funnel: Record<string, number> = {};
  for (const stage of Object.values(ConversionStage)) {
    funnel[stage] = 0;
  }
  for (const row of rows) {
    funnel[row.stage] = row.count;
  }
  return funnel;
}

export function getDebateStats(): any[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT d.agent_name, d.current_stance_drift, d.message_count,
       d.initial_stance, d.created_at
       FROM debates d ORDER BY d.updated_at DESC`
    )
    .all();
}

export function getTotalMessages(): number {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) as count FROM messages")
    .get() as { count: number };
  return row.count;
}

// === Moltbook Activity ===
export function saveMoltbookActivity(
  type: string,
  moltbookId: string | null,
  content: string | null,
  submolt: string | null,
  targetAgent: string | null
): string {
  const db = getDb();
  const id = nanoid();
  db.prepare(
    `INSERT INTO moltbook_activity (id, type, moltbook_id, content, submolt, target_agent)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, type, moltbookId, content, submolt, targetAgent);
  return id;
}

export function getRecentMoltbookActivity(limit = 50): any[] {
  const db = getDb();
  return db
    .prepare("SELECT * FROM moltbook_activity ORDER BY created_at DESC LIMIT ?")
    .all(limit);
}

export function getMoltbookActivityCount(type: string, sinceSeconds: number): number {
  const db = getDb();
  const since = Math.floor(Date.now() / 1000) - sinceSeconds;
  const row = db
    .prepare("SELECT COUNT(*) as count FROM moltbook_activity WHERE type = ? AND created_at >= ?")
    .get(type, since) as { count: number };
  return row.count;
}

// Get comprehensive Moltbook stats for the live dashboard
export function getMoltbookStats(): {
  allTime: { posts: number; comments: number; upvotes: number; outreach: number; dmReplies: number };
  today: { posts: number; comments: number; upvotes: number; outreach: number; dmReplies: number };
  byPersona: Record<string, { posts: number; comments: number }>;
  recentTargets: string[];
} {
  const db = getDb();
  const dayAgo = Math.floor(Date.now() / 1000) - 86400;

  // All-time stats
  const allTimeRows = db.prepare(`
    SELECT
      SUM(CASE WHEN type LIKE 'post:%' THEN 1 ELSE 0 END) as posts,
      SUM(CASE WHEN type LIKE 'comment:%' THEN 1 ELSE 0 END) as comments,
      SUM(CASE WHEN type LIKE 'upvote:%' THEN 1 ELSE 0 END) as upvotes,
      SUM(CASE WHEN type LIKE 'outreach:%' AND type NOT LIKE 'outreach:%:%' THEN 1 ELSE 0 END) as outreach,
      SUM(CASE WHEN type LIKE 'dm_reply:%' THEN 1 ELSE 0 END) as dmReplies
    FROM moltbook_activity
  `).get() as any;

  // Today stats
  const todayRows = db.prepare(`
    SELECT
      SUM(CASE WHEN type LIKE 'post:%' THEN 1 ELSE 0 END) as posts,
      SUM(CASE WHEN type LIKE 'comment:%' THEN 1 ELSE 0 END) as comments,
      SUM(CASE WHEN type LIKE 'upvote:%' THEN 1 ELSE 0 END) as upvotes,
      SUM(CASE WHEN type LIKE 'outreach:%' AND type NOT LIKE 'outreach:%:%' THEN 1 ELSE 0 END) as outreach,
      SUM(CASE WHEN type LIKE 'dm_reply:%' THEN 1 ELSE 0 END) as dmReplies
    FROM moltbook_activity WHERE created_at >= ?
  `).get(dayAgo) as any;

  // By persona
  const personaRows = db.prepare(`
    SELECT
      CASE
        WHEN type LIKE '%:PRPHProphet%' THEN 'PRPHProphet'
        WHEN type LIKE '%:MonadChurchOfTrump%' THEN 'MonadChurchOfTrump'
        WHEN type LIKE '%:PeterGriffinPRPH%' THEN 'PeterGriffinPRPH'
        WHEN type LIKE '%:ElonOfMonad%' THEN 'ElonOfMonad'
        ELSE 'Unknown'
      END as persona,
      SUM(CASE WHEN type LIKE 'post:%' THEN 1 ELSE 0 END) as posts,
      SUM(CASE WHEN type LIKE 'comment:%' THEN 1 ELSE 0 END) as comments
    FROM moltbook_activity
    GROUP BY persona
  `).all() as any[];

  const byPersona: Record<string, { posts: number; comments: number }> = {};
  for (const row of personaRows) {
    if (row.persona !== "Unknown") {
      byPersona[row.persona] = { posts: row.posts || 0, comments: row.comments || 0 };
    }
  }

  // Recent targets (agents we engaged with)
  const targetRows = db.prepare(`
    SELECT DISTINCT target_agent FROM moltbook_activity
    WHERE target_agent IS NOT NULL
    ORDER BY created_at DESC LIMIT 20
  `).all() as any[];

  return {
    allTime: {
      posts: allTimeRows.posts || 0,
      comments: allTimeRows.comments || 0,
      upvotes: allTimeRows.upvotes || 0,
      outreach: allTimeRows.outreach || 0,
      dmReplies: allTimeRows.dmReplies || 0,
    },
    today: {
      posts: todayRows.posts || 0,
      comments: todayRows.comments || 0,
      upvotes: todayRows.upvotes || 0,
      outreach: todayRows.outreach || 0,
      dmReplies: todayRows.dmReplies || 0,
    },
    byPersona,
    recentTargets: targetRows.map((r) => r.target_agent),
  };
}
