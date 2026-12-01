import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BufferJSON, initAuthCreds, proto } from '@whiskeysockets/baileys';

function normalizeAuthKey(category, id) {
  return `${category}-${id}`.replace(/\//g, '__').replace(/:/g, '-');
}

/**
 * SQLite-backed Baileys auth state with atomic transactions and automatic
 * one-time migration from legacy multi-file JSON auth_info directories.
 */
export async function useSqliteAuthState(authDir = './auth_info') {
  const isMemory = authDir === ':memory:';
  if (!isMemory) {
    mkdirSync(authDir, { recursive: true });
  }

  const dbPath = isMemory ? ':memory:' : join(authDir, 'auth.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS wa_auth (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  const getStmt = db.prepare('SELECT value FROM wa_auth WHERE key = ?');
  const upsertStmt = db.prepare(`
    INSERT INTO wa_auth (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  const deleteStmt = db.prepare('DELETE FROM wa_auth WHERE key = ?');

  // One-time migration from legacy useMultiFileAuthState JSON files if auth.db is fresh
  if (!isMemory && !getStmt.get('creds') && existsSync(join(authDir, 'creds.json'))) {
    const files = readdirSync(authDir).filter((f) => f.endsWith('.json'));
    db.exec('BEGIN');
    try {
      for (const file of files) {
        const key = file.slice(0, -5); // strip .json
        const raw = readFileSync(join(authDir, file), 'utf-8');
        upsertStmt.run(key, raw);
      }
      db.exec('COMMIT');
      console.log(`[duitlog] Migrated ${files.length} auth files into ${dbPath}`);
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  function readData(key) {
    const row = getStmt.get(key);
    if (!row) return null;
    try {
      return JSON.parse(row.value, BufferJSON.reviver);
    } catch {
      return null;
    }
  }

  function writeData(key, data) {
    upsertStmt.run(key, JSON.stringify(data, BufferJSON.replacer));
  }

  const creds = readData('creds') || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          for (const id of ids) {
            let value = readData(normalizeAuthKey(type, id));
            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            data[id] = value;
          }
          return data;
        },
        set: async (data) => {
          db.exec('BEGIN');
          try {
            for (const category in data) {
              for (const id in data[category]) {
                const value = data[category][id];
                const key = normalizeAuthKey(category, id);
                if (value) {
                  writeData(key, value);
                } else {
                  deleteStmt.run(key);
                }
              }
            }
            db.exec('COMMIT');
          } catch (err) {
            db.exec('ROLLBACK');
            throw err;
          }
        },
      },
    },
    saveCreds: async () => {
      writeData('creds', creds);
    },
    close: () => {
      db.close();
    },
  };
}
