import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { initDb } from '../src/db.js';
import { startDashboardServer } from '../src/dashboard.js';

describe('dashboard server', () => {
  it('serves HTML and supports overview, create, filter, and delete APIs', async () => {
    const db = initDb(':memory:');
    const dashboard = await startDashboardServer({ db, port: 0, host: '127.0.0.1' });

    try {
      const htmlRes = await fetch(`${dashboard.url}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.match(html, /DuitLog/);

      const createRes = await fetch(`${dashboard.url}/api/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item: 'nasi padang',
          amountIdr: 20000,
          senderName: 'Yudha',
          groupJid: '120363000000000000@g.us',
        }),
      });
      assert.equal(createRes.status, 201);
      const created = await createRes.json();
      assert.equal(created.inserted, true);

      const overviewRes = await fetch(`${dashboard.url}/api/overview`);
      assert.equal(overviewRes.status, 200);
      const overview = await overviewRes.json();
      assert.equal(overview.today.totalIdr, 20000);
      assert.equal(overview.today.count, 1);
      assert.equal(overview.groups.length, 1);

      const listRes = await fetch(`${dashboard.url}/api/expenses?search=padang`);
      assert.equal(listRes.status, 200);
      const list = await listRes.json();
      assert.equal(list.totalCount, 1);
      assert.equal(list.rows[0].item, 'nasi padang');

      const delRes = await fetch(`${dashboard.url}/api/expenses/${list.rows[0].id}`, {
        method: 'DELETE',
      });
      assert.equal(delRes.status, 200);
      const delBody = await delRes.json();
      assert.equal(delBody.deleted, true);

      const afterRes = await fetch(`${dashboard.url}/api/expenses`);
      const after = await afterRes.json();
      assert.equal(after.totalCount, 0);
    } finally {
      await dashboard.close();
      db.close();
    }
  });
});
