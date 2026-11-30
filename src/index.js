import 'dotenv/config';
import { initDb } from './db.js';
import { startDashboardServer } from './dashboard.js';
import { DEFAULT_GROQ_VISION_MODEL } from './receipt.js';
import { startWhatsAppListener } from './whatsapp.js';

const dbPath = process.env.DB_PATH || './data/expenses.db';
const authDir = process.env.AUTH_DIR || './auth_info';
const targetGroupJid = (process.env.TARGET_GROUP_JID || '').trim();
const replyConfirmation = process.env.REPLY_CONFIRMATION !== 'false';
const dashboardPort = Number(process.env.DASHBOARD_PORT || 3000);
const dashboardHost = process.env.DASHBOARD_HOST || '127.0.0.1';
const groqApiKey = (process.env.GROQ_API_KEY || '').trim();
const groqVisionModel = (process.env.GROQ_VISION_MODEL || DEFAULT_GROQ_VISION_MODEL).trim();

const db = initDb(dbPath);
console.log(`[duitlog] SQLite initialized at ${dbPath}`);
console.log(
  groqApiKey
    ? `[duitlog] Groq receipt scanning enabled (model=${groqVisionModel})`
    : '[duitlog] Groq receipt scanning disabled (set GROQ_API_KEY in .env to enable)',
);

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
  groqApiKey,
  groqVisionModel,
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
