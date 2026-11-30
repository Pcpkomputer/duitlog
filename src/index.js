import 'dotenv/config';
import { initDb } from './db.js';
import { startDashboardServer } from './dashboard.js';
import { startWhatsAppListener } from './whatsapp.js';

const dbPath = process.env.DB_PATH || './data/expenses.db';
const authDir = process.env.AUTH_DIR || './auth_info';
const targetGroupJid = (process.env.TARGET_GROUP_JID || '').trim();
const replyConfirmation = process.env.REPLY_CONFIRMATION !== 'false';
const dashboardPort = Number(process.env.DASHBOARD_PORT || 3000);
const dashboardHost = process.env.DASHBOARD_HOST || '127.0.0.1';

const db = initDb(dbPath);
console.log(`[duitlog] SQLite initialized at ${dbPath}`);

const dashboard = await startDashboardServer({
  db,
  port: dashboardPort,
  host: dashboardHost,
});
console.log(`[duitlog] Admin dashboard running at ${dashboard.url}`);

const listener = await startWhatsAppListener({
  db,
  authDir,
  targetGroupJid,
  replyConfirmation,
});

async function shutdown(signal) {
  console.log(`\n[duitlog] Received ${signal}, shutting down cleanly...`);
  listener.stop();
  await dashboard.close();
  db.close();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('[duitlog] Unhandled rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[duitlog] Uncaught exception:', err);
});
