import { mkdirSync } from 'node:fs';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import {
  Browsers,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  makeWASocket,
} from '@whiskeysockets/baileys';
import { useSqliteAuthState } from './auth-store.js';
import { formatIdr, parseExpenses } from './parser.js';
import { DEFAULT_GROQ_VISION_MODEL, extractExpensesFromReceipt } from './receipt.js';

const BASE_RECONNECT_MS = 2_000;
const MAX_RECONNECT_MS = 60_000;

function unwrapMessage(message) {
  let current = message;
  for (let i = 0; i < 5 && current; i++) {
    const inner =
      current.ephemeralMessage?.message ||
      current.viewOnceMessage?.message ||
      current.viewOnceMessageV2?.message ||
      current.viewOnceMessageV2Extension?.message ||
      current.documentWithCaptionMessage?.message ||
      current.deviceSentMessage?.message ||
      current.editedMessage?.message?.protocolMessage?.editedMessage ||
      current.editedMessage?.message;
    if (!inner) break;
    current = inner;
  }
  return current;
}

function extractMessageText(message) {
  const m = unwrapMessage(message);
  if (!m) return '';
  if (m.conversation) return m.conversation;
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text;
  if (m.imageMessage?.caption) return m.imageMessage.caption;
  if (m.videoMessage?.caption) return m.videoMessage.caption;
  return '';
}

function getBackoffDelay(attempt) {
  const exponential = Math.min(MAX_RECONNECT_MS, BASE_RECONNECT_MS * 2 ** attempt);
  const jitter = Math.floor(Math.random() * 1_000);
  return exponential + jitter;
}

/**
 * Start the resilient WhatsApp group listener using Baileys.
 */
export async function startWhatsAppListener({
  db,
  authDir = './auth_info',
  targetGroupJid = '',
  replyConfirmation = true,
  groqApiKey = '',
  groqVisionModel = DEFAULT_GROQ_VISION_MODEL,
}) {
  mkdirSync(authDir, { recursive: true });

  const baileysLogger = pino({ level: 'warn' });
  const sentMessageIds = new Set();
  const messageCache = new Map();

  let sock = null;
  let authState = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let isShuttingDown = false;

  function cacheMessage(msg) {
    const id = msg?.key?.id;
    const remoteJid = msg?.key?.remoteJid;
    if (!id || !remoteJid || !msg?.message) return;
    const cacheKey = `${remoteJid}:${id}`;
    messageCache.set(cacheKey, msg.message);
    if (messageCache.size > 500) {
      const oldestKey = messageCache.keys().next().value;
      messageCache.delete(oldestKey);
    }
  }

  function trackSentMessage(sent) {
    const id = sent?.key?.id;
    if (!id) return;
    cacheMessage(sent);
    sentMessageIds.add(id);
    if (sentMessageIds.size > 500) {
      const oldest = sentMessageIds.values().next().value;
      sentMessageIds.delete(oldest);
    }
  }

  async function replyInGroup(groupJid, text, quotedMsg) {
    if (!sock) return;
    const sent = await sock.sendMessage(groupJid, { text }, { quoted: quotedMsg });
    trackSentMessage(sent);
  }

  async function handleCommand(command, groupJid, msg) {
    const cmd = command.toLowerCase();

    if (cmd === '!today' || cmd === '!hariini') {
      const { totalIdr, count } = db.getSummary({ groupJid, period: 'today' });
      await replyInGroup(
        groupJid,
        `📊 Today's expenses: ${formatIdr(totalIdr)} (${count} item${count === 1 ? '' : 's'})`,
        msg,
      );
      return true;
    }

    if (cmd === '!month' || cmd === '!bulan') {
      const { totalIdr, count } = db.getSummary({ groupJid, period: 'month' });
      await replyInGroup(
        groupJid,
        `📅 This month's expenses: ${formatIdr(totalIdr)} (${count} item${count === 1 ? '' : 's'})`,
        msg,
      );
      return true;
    }

    if (cmd === '!recent' || cmd === '!terbaru') {
      const rows = db.getRecentExpenses({ groupJid, limit: 5 });
      if (rows.length === 0) {
        await replyInGroup(groupJid, 'No expenses recorded in this group yet.', msg);
        return true;
      }
      const lines = rows.map(
        (r, i) => `${i + 1}. ${r.item} — ${formatIdr(r.amount_idr)}`,
      );
      await replyInGroup(groupJid, `🧾 Recent expenses:\n${lines.join('\n')}`, msg);
      return true;
    }

    if (cmd === '!help') {
      await replyInGroup(
        groupJid,
        [
          '💡 *DuitLog Commands*',
          '• Send `<item> <amount>` (e.g. `nasi padang 20k`, `kopi 25.000`) to log an expense',
          '• `!today` / `!hariini` — today total',
          '• `!month` / `!bulan` — this month total',
          '• `!recent` / `!terbaru` — last 5 expenses',
        ].join('\n'),
        msg,
      );
      return true;
    }

    return false;
  }

  async function connect() {
    if (isShuttingDown) return;

    if (authState) {
      try {
        authState.close();
      } catch {
        // Ignore close errors before reconnect
      }
    }

    authState = await useSqliteAuthState(authDir);
    const { state, saveCreds } = authState;

    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      // Fallback to Baileys bundled default if version check fails offline
    }

    sock = makeWASocket({
      version,
      auth: state,
      logger: baileysLogger,
      browser: Browsers.macOS('DuitLog'),
      markOnlineOnConnect: false,
      keepAliveIntervalMs: 30_000,
      syncFullHistory: false,
      getMessage: async (key) => {
        if (!key?.remoteJid || !key?.id) return undefined;
        return messageCache.get(`${key.remoteJid}:${key.id}`);
      },
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        console.log('\n[duitlog] Scan this QR code with WhatsApp (Linked Devices):');
        qrcode.generate(qr, { small: true });
      }

      if (connection === 'open') {
        reconnectAttempt = 0;
        console.log('[duitlog] Connected to WhatsApp.');

        try {
          const groups = await sock.groupFetchAllParticipating();
          const groupList = Object.values(groups);
          if (groupList.length > 0) {
            console.log('[duitlog] Available groups:');
            for (const g of groupList) {
              const marker = targetGroupJid && g.id === targetGroupJid ? ' [ACTIVE TARGET]' : '';
              console.log(`  - ${g.subject} => ${g.id}${marker}`);
            }
          }
        } catch (err) {
          console.warn('[duitlog] Could not list groups:', err?.message || err);
        }

        if (targetGroupJid) {
          console.log(`[duitlog] Listening only to group: ${targetGroupJid}`);
        } else {
          console.log('[duitlog] Listening to ALL groups (set TARGET_GROUP_JID in .env to filter).');
        }
      }

      if (connection === 'close') {
        if (isShuttingDown) return;

        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const isLoggedOut = statusCode === DisconnectReason.loggedOut;

        if (isLoggedOut) {
          console.error(
            `[duitlog] WhatsApp session logged out (401). Delete "${authDir}" and restart to scan a new QR code.`,
          );
          return;
        }

        // Stream restart (515) should reconnect immediately; other drops use exponential backoff.
        const isImmediate = statusCode === DisconnectReason.restartRequired;
        const delayMs = isImmediate ? 500 : getBackoffDelay(reconnectAttempt);
        reconnectAttempt += 1;

        console.warn(
          `[duitlog] Connection closed (code=${statusCode ?? 'unknown'}). Reconnecting in ${delayMs}ms...`,
        );

        reconnectTimer = setTimeout(() => {
          connect().catch((err) => {
            console.error('[duitlog] Reconnect failed:', err?.message || err);
          });
        }, delayMs);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      const jids = messages.map((m) => m.key?.remoteJid || 'unknown').join(',');
      console.log(`[duitlog] upsert type=${type} count=${messages.length} jids=${jids}`);
      if (type !== 'notify' && type !== 'append') return;

      const nowSec = Math.floor(Date.now() / 1000);

      for (const msg of messages) {
        try {
          cacheMessage(msg);
          if (type === 'append') {
            const ts = Number(msg.messageTimestamp || 0);
            if (ts && nowSec - ts > 300) continue;
          }

          const messageId = msg.key?.id;
          if (!messageId || sentMessageIds.has(messageId)) continue;

          const groupJid = msg.key?.remoteJid;
          if (!groupJid || !groupJid.endsWith('@g.us')) continue;
          if (targetGroupJid && groupJid !== targetGroupJid) continue;

          const unwrapped = unwrapMessage(msg.message);
          const text = extractMessageText(unwrapped).trim();
          const imageMessage = unwrapped?.imageMessage;
          const msgTypes = unwrapped ? Object.keys(unwrapped).join(',') : 'empty';
          console.log(
            `[duitlog] Incoming group msg (id=${messageId}, fromMe=${Boolean(msg.key?.fromMe)}, types=${msgTypes})`,
          );
          if (!text && !imageMessage) continue;

          if (text.startsWith('!')) {
            const firstToken = text.split(/\s+/)[0];
            const handled = await handleCommand(firstToken, groupJid, msg);
            if (handled) continue;
          }

          let parsed = text ? parseExpenses(text) : [];
          let rawText = text;

          if (parsed.length === 0 && imageMessage && groqApiKey) {
            try {
              const imageBuffer = await downloadMediaMessage(
                msg,
                'buffer',
                {},
                {
                  logger: baileysLogger,
                  reuploadRequest: sock.updateMediaMessage,
                },
              );
              const receiptExpenses = await extractExpensesFromReceipt({
                imageBuffer,
                mimeType: imageMessage.mimetype || 'image/jpeg',
                caption: text,
                apiKey: groqApiKey,
                model: groqVisionModel,
              });
              if (receiptExpenses.length > 0) {
                parsed = receiptExpenses;
                rawText = text ? `[receipt] ${text}` : '[receipt image]';
              }
            } catch (err) {
              console.error('[duitlog] Receipt OCR failed:', err?.message || err);
            }
          }

          if (parsed.length === 0) continue;

          const senderJid = msg.key.participant || msg.key.remoteJid;
          const senderName = msg.pushName || null;
          const createdAt = msg.messageTimestamp
            ? new Date(Number(msg.messageTimestamp) * 1000).toISOString()
            : new Date().toISOString();

          const savedItems = [];
          parsed.forEach((entry, index) => {
            const uniqueId = parsed.length === 1 ? messageId : `${messageId}:${index}`;
            const res = db.insertExpense({
              messageId: uniqueId,
              groupJid,
              senderJid,
              senderName,
              item: entry.item,
              amountIdr: entry.amountIdr,
              rawText,
              createdAt,
            });
            if (res.inserted) {
              savedItems.push(entry);
              console.log(
                `[duitlog] Saved: "${entry.item}" = ${formatIdr(entry.amountIdr)} (group=${groupJid}, sender=${senderName || senderJid})`,
              );
            }
          });

          if (replyConfirmation && savedItems.length > 0) {
            const summaryLines = savedItems.map(
              (item) => `✅ ${item.item} — ${formatIdr(item.amountIdr)}`,
            );
            await replyInGroup(groupJid, summaryLines.join('\n'), msg);
          }
        } catch (err) {
          console.error('[duitlog] Error processing message:', err?.message || err);
        }
      }
    });
  }

  await connect();

  return {
    stop() {
      isShuttingDown = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (sock) {
        try {
          sock.end(undefined);
        } catch {
          // Ignore socket close errors during shutdown
        }
      }
      if (authState) {
        try {
          authState.close();
        } catch {
          // Ignore auth DB close errors during shutdown
        }
      }
    },
  };
}
