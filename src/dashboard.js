import http from 'node:http';
import { randomUUID } from 'node:crypto';

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const DASHBOARD_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DuitLog — Local Expense Dashboard</title>
  <style>
    :root {
      --bg: #0b0f17;
      --surface: #121826;
      --surface-2: #1a2234;
      --border: #263147;
      --text: #e6edf7;
      --muted: #8b9bb4;
      --accent: #22c55e;
      --accent-soft: rgba(34, 197, 94, 0.14);
      --danger: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 16px 48px;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 24px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand h1 {
      margin: 0;
      font-size: 22px;
      letter-spacing: -0.02em;
    }
    .badge {
      font-size: 12px;
      padding: 3px 10px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }
    .header-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      color: var(--muted);
    }
    .cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 14px;
      margin-bottom: 20px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px 18px;
    }
    .card-label {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--muted);
    }
    .card-value {
      font-size: 24px;
      font-weight: 700;
      margin-top: 6px;
      color: var(--text);
    }
    .card-sub {
      font-size: 12px;
      color: var(--muted);
      margin-top: 4px;
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 18px;
      margin-bottom: 20px;
    }
    .panel-title {
      margin: 0 0 14px;
      font-size: 15px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .chart {
      display: grid;
      grid-template-columns: repeat(14, 1fr);
      gap: 8px;
      align-items: end;
      height: 140px;
      padding-top: 12px;
    }
    .bar-col {
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
      justify-content: flex-end;
      gap: 6px;
    }
    .bar {
      width: 100%;
      max-width: 34px;
      background: linear-gradient(180deg, #4ade80, #16a34a);
      border-radius: 6px 6px 2px 2px;
      min-height: 3px;
      transition: height 0.2s ease;
    }
    .bar.empty {
      background: var(--surface-2);
    }
    .bar-label {
      font-size: 10px;
      color: var(--muted);
      white-space: nowrap;
    }
    .filters {
      display: grid;
      grid-template-columns: 2fr 1.4fr 1fr 1fr auto;
      gap: 10px;
      margin-bottom: 14px;
    }
    .add-form {
      display: grid;
      grid-template-columns: 2fr 1fr 1fr auto;
      gap: 10px;
    }
    input, select, button {
      font: inherit;
      font-size: 13px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      padding: 8px 11px;
    }
    input:focus, select:focus {
      outline: 1px solid var(--accent);
      border-color: var(--accent);
    }
    button {
      cursor: pointer;
      font-weight: 600;
    }
    button.primary {
      background: var(--accent);
      color: #052e16;
      border-color: var(--accent);
    }
    button.ghost {
      background: transparent;
      color: var(--muted);
    }
    button.danger {
      background: transparent;
      color: var(--danger);
      border-color: rgba(239, 68, 68, 0.35);
      padding: 4px 9px;
      font-size: 12px;
    }
    .table-wrap {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      text-align: left;
      padding: 10px 8px;
      border-bottom: 1px solid var(--border);
    }
    th {
      color: var(--muted);
      font-weight: 600;
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .amount {
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      color: #86efac;
    }
    .muted { color: var(--muted); }
    .empty-state {
      text-align: center;
      padding: 32px 12px;
      color: var(--muted);
    }
    @media (max-width: 780px) {
      .filters, .add-form {
        grid-template-columns: 1fr;
      }
      .chart {
        gap: 4px;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div class="brand">
        <h1>DuitLog</h1>
        <span class="badge">IDR • SQLite</span>
      </div>
      <div class="header-actions">
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input type="checkbox" id="autoRefresh" checked />
          Auto-refresh (10s)
        </label>
        <button class="ghost" id="refreshBtn">Refresh</button>
      </div>
    </header>

    <section class="cards">
      <div class="card">
        <div class="card-label">Today</div>
        <div class="card-value" id="todayTotal">Rp 0</div>
        <div class="card-sub" id="todayCount">0 items</div>
      </div>
      <div class="card">
        <div class="card-label">This Month</div>
        <div class="card-value" id="monthTotal">Rp 0</div>
        <div class="card-sub" id="monthCount">0 items</div>
      </div>
      <div class="card">
        <div class="card-label">All Time</div>
        <div class="card-value" id="allTotal">Rp 0</div>
        <div class="card-sub" id="allCount">0 items</div>
      </div>
      <div class="card">
        <div class="card-label">Filtered View</div>
        <div class="card-value" id="filteredTotal">Rp 0</div>
        <div class="card-sub" id="filteredCount">0 items</div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-title">
        <span>Last 14 Days</span>
        <span class="muted" style="font-size:12px;" id="chartPeak"></span>
      </div>
      <div class="chart" id="dailyChart"></div>
    </section>

    <section class="panel">
      <div class="panel-title"><span>Quick Add Expense</span></div>
      <form class="add-form" id="addForm">
        <input type="text" id="addItem" placeholder="Item (e.g. nasi padang)" required />
        <input type="number" id="addAmount" placeholder="Amount IDR (e.g. 20000)" min="1" required />
        <input type="text" id="addSender" placeholder="Sender (optional)" />
        <button type="submit" class="primary">Add</button>
      </form>
    </section>

    <section class="panel">
      <div class="panel-title"><span>Expense Log</span></div>
      <div class="filters">
        <input type="text" id="searchInput" placeholder="Search item or sender..." />
        <select id="groupSelect">
          <option value="">All Groups</option>
        </select>
        <input type="date" id="fromDate" />
        <input type="date" id="toDate" />
        <button class="ghost" id="clearFiltersBtn">Clear</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Time</th>
              <th>Item</th>
              <th>Amount</th>
              <th>Sender</th>
              <th>Group</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="expenseRows"></tbody>
        </table>
      </div>
    </section>
  </div>

  <script>
    const fmt = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    });
    const formatIdr = (n) => fmt.format(Number(n) || 0);

    const els = {
      todayTotal: document.getElementById('todayTotal'),
      todayCount: document.getElementById('todayCount'),
      monthTotal: document.getElementById('monthTotal'),
      monthCount: document.getElementById('monthCount'),
      allTotal: document.getElementById('allTotal'),
      allCount: document.getElementById('allCount'),
      filteredTotal: document.getElementById('filteredTotal'),
      filteredCount: document.getElementById('filteredCount'),
      dailyChart: document.getElementById('dailyChart'),
      chartPeak: document.getElementById('chartPeak'),
      searchInput: document.getElementById('searchInput'),
      groupSelect: document.getElementById('groupSelect'),
      fromDate: document.getElementById('fromDate'),
      toDate: document.getElementById('toDate'),
      expenseRows: document.getElementById('expenseRows'),
      autoRefresh: document.getElementById('autoRefresh'),
      refreshBtn: document.getElementById('refreshBtn'),
      clearFiltersBtn: document.getElementById('clearFiltersBtn'),
      addForm: document.getElementById('addForm'),
      addItem: document.getElementById('addItem'),
      addAmount: document.getElementById('addAmount'),
      addSender: document.getElementById('addSender'),
    };

    function escapeHtml(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function renderChart(dailyRows) {
      const byDay = new Map(dailyRows.map((d) => [d.day, d]));
      const days = [];
      for (let i = 13; i >= 0; i--) {
        const d = new Date();
        d.setDate(d.getDate() - i);
        const key = d.toLocaleDateString('en-CA');
        const entry = byDay.get(key) || { day: key, totalIdr: 0, count: 0 };
        days.push(entry);
      }

      const max = Math.max(1, ...days.map((d) => d.totalIdr));
      els.chartPeak.textContent = max > 1 ? 'Peak: ' + formatIdr(max) : '';

      els.dailyChart.innerHTML = days
        .map((d) => {
          const pct = d.totalIdr > 0 ? Math.max(6, Math.round((d.totalIdr / max) * 100)) : 4;
          const label = d.day.slice(5);
          const title = d.day + ': ' + formatIdr(d.totalIdr) + ' (' + d.count + ' items)';
          return (
            '<div class="bar-col" title="' + escapeHtml(title) + '">' +
              '<div class="bar ' + (d.totalIdr === 0 ? 'empty' : '') + '" style="height:' + pct + '%"></div>' +
              '<div class="bar-label">' + escapeHtml(label) + '</div>' +
            '</div>'
          );
        })
        .join('');
    }

    function renderGroups(groups) {
      const current = els.groupSelect.value;
      const options = ['<option value="">All Groups</option>'].concat(
        groups.map(
          (g) =>
            '<option value="' + escapeHtml(g.groupJid) + '">' +
            escapeHtml(g.groupJid) + ' (' + g.count + ')' +
            '</option>',
        ),
      );
      els.groupSelect.innerHTML = options.join('');
      els.groupSelect.value = current;
    }

    function renderExpenses(rows) {
      if (!rows.length) {
        els.expenseRows.innerHTML =
          '<tr><td colspan="6" class="empty-state">No expenses match the current filter.</td></tr>';
        return;
      }

      els.expenseRows.innerHTML = rows
        .map((r) => {
          const dt = new Date(r.created_at);
          const timeStr = isNaN(dt.getTime())
            ? r.created_at
            : dt.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
          return (
            '<tr>' +
              '<td class="muted">' + escapeHtml(timeStr) + '</td>' +
              '<td>' + escapeHtml(r.item) + '</td>' +
              '<td class="amount">' + escapeHtml(formatIdr(r.amount_idr)) + '</td>' +
              '<td>' + escapeHtml(r.sender_name || r.sender_jid || '-') + '</td>' +
              '<td class="muted">' + escapeHtml(r.group_jid) + '</td>' +
              '<td><button class="danger" data-delete-id="' + r.id + '">Delete</button></td>' +
            '</tr>'
          );
        })
        .join('');
    }

    async function loadDashboard() {
      const groupJid = els.groupSelect.value;
      const overviewParams = new URLSearchParams();
      if (groupJid) overviewParams.set('groupJid', groupJid);

      const expenseParams = new URLSearchParams({ limit: '100' });
      if (groupJid) expenseParams.set('groupJid', groupJid);
      if (els.searchInput.value.trim()) expenseParams.set('search', els.searchInput.value.trim());
      if (els.fromDate.value) expenseParams.set('fromDate', els.fromDate.value);
      if (els.toDate.value) expenseParams.set('toDate', els.toDate.value);

      const [overviewRes, expensesRes] = await Promise.all([
        fetch('/api/overview?' + overviewParams.toString()),
        fetch('/api/expenses?' + expenseParams.toString()),
      ]);

      const overview = await overviewRes.json();
      const expenses = await expensesRes.json();

      els.todayTotal.textContent = formatIdr(overview.today.totalIdr);
      els.todayCount.textContent = overview.today.count + ' items';
      els.monthTotal.textContent = formatIdr(overview.month.totalIdr);
      els.monthCount.textContent = overview.month.count + ' items';
      els.allTotal.textContent = formatIdr(overview.all.totalIdr);
      els.allCount.textContent = overview.all.count + ' items';
      els.filteredTotal.textContent = formatIdr(expenses.totalIdr);
      els.filteredCount.textContent = expenses.totalCount + ' items';

      renderGroups(overview.groups);
      renderChart(overview.daily);
      renderExpenses(expenses.rows);
    }

    els.expenseRows.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-delete-id]');
      if (!btn) return;
      const id = btn.getAttribute('data-delete-id');
      if (!confirm('Delete this expense?')) return;
      await fetch('/api/expenses/' + id, { method: 'DELETE' });
      loadDashboard();
    });

    els.addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const item = els.addItem.value.trim();
      const amountIdr = Number(els.addAmount.value);
      const senderName = els.addSender.value.trim() || 'Manual';
      if (!item || !Number.isFinite(amountIdr) || amountIdr <= 0) return;

      await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item,
          amountIdr,
          senderName,
          groupJid: els.groupSelect.value || 'manual@local',
        }),
      });
      els.addItem.value = '';
      els.addAmount.value = '';
      loadDashboard();
    });

    [els.searchInput, els.groupSelect, els.fromDate, els.toDate].forEach((el) => {
      el.addEventListener('input', loadDashboard);
      el.addEventListener('change', loadDashboard);
    });

    els.clearFiltersBtn.addEventListener('click', () => {
      els.searchInput.value = '';
      els.groupSelect.value = '';
      els.fromDate.value = '';
      els.toDate.value = '';
      loadDashboard();
    });

    els.refreshBtn.addEventListener('click', loadDashboard);

    setInterval(() => {
      if (els.autoRefresh.checked) {
        loadDashboard().catch(() => {});
      }
    }, 10000);

    loadDashboard();
  </script>
</body>
</html>`;

/**
 * Start the local HTTP admin dashboard server.
 */
export function startDashboardServer({ db, port = 3000, host = '127.0.0.1' }) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const { pathname, searchParams } = url;

      if (req.method === 'GET' && pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(DASHBOARD_HTML);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/overview') {
        const groupJid = searchParams.get('groupJid') || null;
        return sendJson(res, 200, {
          today: db.getSummary({ groupJid, period: 'today' }),
          month: db.getSummary({ groupJid, period: 'month' }),
          all: db.getSummary({ groupJid, period: 'all' }),
          daily: db.getDailyTotals({ groupJid, days: 14 }),
          groups: db.listGroups(),
        });
      }

      if (req.method === 'GET' && pathname === '/api/expenses') {
        const result = db.listExpenses({
          groupJid: searchParams.get('groupJid') || null,
          search: searchParams.get('search') || '',
          fromDate: searchParams.get('fromDate') || '',
          toDate: searchParams.get('toDate') || '',
          limit: searchParams.get('limit') || 50,
          offset: searchParams.get('offset') || 0,
        });
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && pathname === '/api/expenses') {
        const body = await readJsonBody(req);
        const item = String(body.item || '').trim();
        const amountIdr = Math.round(Number(body.amountIdr));
        if (!item || !Number.isFinite(amountIdr) || amountIdr <= 0) {
          return sendJson(res, 400, { error: 'Valid item and positive amountIdr are required' });
        }

        const inserted = db.insertExpense({
          messageId: `manual-${randomUUID()}`,
          groupJid: String(body.groupJid || 'manual@local'),
          senderJid: 'manual@local',
          senderName: String(body.senderName || 'Manual'),
          item,
          amountIdr,
          rawText: `${item} ${amountIdr}`,
          createdAt: new Date().toISOString(),
        });
        return sendJson(res, 201, inserted);
      }

      if (req.method === 'DELETE' && pathname.startsWith('/api/expenses/')) {
        const id = Number(pathname.slice('/api/expenses/'.length));
        if (!Number.isInteger(id) || id <= 0) {
          return sendJson(res, 400, { error: 'Invalid expense id' });
        }
        const deleted = db.deleteExpense(id);
        return sendJson(res, deleted ? 200 : 404, { deleted });
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Internal server error' });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === 'object' && address ? address.port : port;
      resolve({
        server,
        port: actualPort,
        url: `http://${host}:${actualPort}`,
        close() {
          return new Promise((resClose) => server.close(() => resClose()));
        },
      });
    });
  });
}
