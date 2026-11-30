import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initDb } from '../src/db.js';

describe('initDb', () => {
  it('inserts expenses, deduplicates by messageId, and computes summaries', () => {
    const db = initDb(':memory:');
    try {
      const groupJid = '120363000000000000@g.us';
      const now = new Date().toISOString();

      const first = db.insertExpense({
        messageId: 'msg-1',
        groupJid,
        senderJid: '628123456789@s.whatsapp.net',
        senderName: 'Yudha',
        item: 'nasi padang',
        amountIdr: 20000,
        rawText: 'nasi padang 20k',
        createdAt: now,
      });
      assert.equal(first.inserted, true);

      // Duplicate messageId should be ignored
      const duplicate = db.insertExpense({
        messageId: 'msg-1',
        groupJid,
        senderJid: '628123456789@s.whatsapp.net',
        senderName: 'Yudha',
        item: 'nasi padang',
        amountIdr: 20000,
        rawText: 'nasi padang 20k',
        createdAt: now,
      });
      assert.equal(duplicate.inserted, false);

      db.insertExpense({
        messageId: 'msg-2',
        groupJid,
        senderJid: '628123456789@s.whatsapp.net',
        senderName: 'Yudha',
        item: 'kopi',
        amountIdr: 15000,
        rawText: 'kopi 15k',
        createdAt: now,
      });

      const summary = db.getSummary({ groupJid, period: 'today' });
      assert.deepEqual(summary, { totalIdr: 35000, count: 2 });

      const recent = db.getRecentExpenses({ groupJid, limit: 5 });
      assert.equal(recent.length, 2);
      assert.equal(recent[0].item, 'kopi');
      assert.equal(recent[1].item, 'nasi padang');
    } finally {
      db.close();
    }
  });
});
