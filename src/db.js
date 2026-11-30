import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Initialize the local SQLite database for tracking IDR expenses.
 * @param {string} dbPath
 */
export function initDb(dbPath = './data/expenses.db') {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message_id TEXT UNIQUE,
      group_jid TEXT NOT NULL,
      sender_jid TEXT NOT NULL,
      sender_name TEXT,
      item TEXT NOT NULL,
      amount_idr INTEGER NOT NULL,
      raw_text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_expenses_group_created
      ON expenses (group_jid, created_at);
  `);

  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO expenses (
      message_id,
      group_jid,
      sender_jid,
      sender_name,
      item,
      amount_idr,
      raw_text,
      created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  /**
   * Insert an expense record. Duplicate message_id values are ignored.
   * @returns {{ inserted: boolean, id: number | bigint | null }}
   */
  function insertExpense({
    messageId,
    groupJid,
    senderJid,
    senderName = null,
    item,
    amountIdr,
    rawText,
    createdAt = new Date().toISOString(),
  }) {
    const result = insertStmt.run(
      messageId,
      groupJid,
      senderJid,
      senderName,
      item,
      amountIdr,
      rawText,
      createdAt,
    );

    return {
      inserted: result.changes > 0,
      id: result.changes > 0 ? result.lastInsertRowid : null,
    };
  }

  /**
   * Get total IDR spent and count for a period ('today' | 'month' | 'all').
   */
  function getSummary({ groupJid = null, period = 'today' } = {}) {
    const conditions = [];
    const params = [];

    if (groupJid) {
      conditions.push('group_jid = ?');
      params.push(groupJid);
    }

    const now = new Date();
    if (period === 'today') {
      const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      conditions.push('created_at >= ?');
      params.push(startOfDay);
    } else if (period === 'month') {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      conditions.push('created_at >= ?');
      params.push(startOfMonth);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const row = db
      .prepare(
        `SELECT COALESCE(SUM(amount_idr), 0) AS total_idr, COUNT(*) AS count
         FROM expenses ${where}`,
      )
      .get(...params);

    return {
      totalIdr: Number(row?.total_idr ?? 0),
      count: Number(row?.count ?? 0),
    };
  }

  /**
   * Get the most recent expenses, optionally filtered by group JID.
   */
  function getRecentExpenses({ groupJid = null, limit = 5 } = {}) {
    const safeLimit = Math.max(1, Math.min(50, Number(limit) || 5));
    if (groupJid) {
      return db
        .prepare(
          `SELECT id, item, amount_idr, sender_name, created_at
           FROM expenses
           WHERE group_jid = ?
           ORDER BY id DESC
           LIMIT ?`,
        )
        .all(groupJid, safeLimit);
    }

    return db
      .prepare(
        `SELECT id, item, amount_idr, sender_name, created_at
         FROM expenses
         ORDER BY id DESC
         LIMIT ?`,
      )
      .all(safeLimit);
  }

  function buildExpenseFilter({ groupJid = null, search = '', fromDate = '', toDate = '' } = {}) {
    const conditions = [];
    const params = [];

    if (groupJid) {
      conditions.push('group_jid = ?');
      params.push(groupJid);
    }

    if (search) {
      conditions.push('(LOWER(item) LIKE ? OR LOWER(COALESCE(sender_name, \'\')) LIKE ?)');
      const term = `%${search.toLowerCase()}%`;
      params.push(term, term);
    }

    if (fromDate) {
      conditions.push('created_at >= ?');
      params.push(new Date(`${fromDate}T00:00:00`).toISOString());
    }

    if (toDate) {
      conditions.push('created_at <= ?');
      params.push(new Date(`${toDate}T23:59:59.999`).toISOString());
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return { where, params };
  }

  /**
   * List expenses with optional filters and pagination.
   */
  function listExpenses({
    groupJid = null,
    search = '',
    fromDate = '',
    toDate = '',
    limit = 50,
    offset = 0,
  } = {}) {
    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
    const safeOffset = Math.max(0, Number(offset) || 0);
    const { where, params } = buildExpenseFilter({ groupJid, search, fromDate, toDate });

    const rows = db
      .prepare(
        `SELECT id, group_jid, sender_jid, sender_name, item, amount_idr, raw_text, created_at
         FROM expenses
         ${where}
         ORDER BY created_at DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...params, safeLimit, safeOffset);

    const agg = db
      .prepare(
        `SELECT COUNT(*) AS count, COALESCE(SUM(amount_idr), 0) AS total_idr
         FROM expenses
         ${where}`,
      )
      .get(...params);

    return {
      rows,
      totalCount: Number(agg?.count ?? 0),
      totalIdr: Number(agg?.total_idr ?? 0),
    };
  }

  /**
   * Get daily totals for the last N days (local date).
   */
  function getDailyTotals({ groupJid = null, days = 14 } = {}) {
    const safeDays = Math.max(1, Math.min(90, Number(days) || 14));
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (safeDays - 1));

    const conditions = ['created_at >= ?'];
    const params = [start.toISOString()];
    if (groupJid) {
      conditions.push('group_jid = ?');
      params.push(groupJid);
    }

    const rows = db
      .prepare(
        `SELECT date(created_at, 'localtime') AS day,
                COALESCE(SUM(amount_idr), 0) AS total_idr,
                COUNT(*) AS count
         FROM expenses
         WHERE ${conditions.join(' AND ')}
         GROUP BY day
         ORDER BY day ASC`,
      )
      .all(...params);

    return rows.map((r) => ({
      day: r.day,
      totalIdr: Number(r.total_idr ?? 0),
      count: Number(r.count ?? 0),
    }));
  }

  /**
   * List distinct group JIDs present in the database.
   */
  function listGroups() {
    return db
      .prepare(
        `SELECT group_jid, COUNT(*) AS count, COALESCE(SUM(amount_idr), 0) AS total_idr
         FROM expenses
         GROUP BY group_jid
         ORDER BY total_idr DESC`,
      )
      .all()
      .map((r) => ({
        groupJid: r.group_jid,
        count: Number(r.count ?? 0),
        totalIdr: Number(r.total_idr ?? 0),
      }));
  }

  /**
   * Delete an expense by ID.
   */
  function deleteExpense(id) {
    const res = db.prepare('DELETE FROM expenses WHERE id = ?').run(Number(id));
    return res.changes > 0;
  }

  function close() {
    db.close();
  }

  return {
    db,
    insertExpense,
    getSummary,
    getRecentExpenses,
    listExpenses,
    getDailyTotals,
    listGroups,
    deleteExpense,
    close,
  };
}
