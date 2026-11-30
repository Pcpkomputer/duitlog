# DuitLog

Free, self-hosted Node.js WhatsApp group expense tracker in **IDR**, backed by local **SQLite**.

## Why `@whiskeysockets/baileys`?
- **100% Free & Open Source** (no WhatsApp Business API fees or third-party SaaS).
- **Lightweight** (pure WebSocket Multi-Device protocol, no headless Chromium/Puppeteer needed).
- **Persistent & Auto-Reconnecting**: Credentials are saved in `./auth_info` so you only scan the QR code once. On network drops or WhatsApp stream restarts, it automatically reconnects with exponential backoff (stopping only if you explicitly unlink the device from your phone).

## Setup

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Start the listener:
   ```bash
   npm start
   ```
3. Scan the QR code shown in your terminal using **WhatsApp → Linked Devices → Link a Device**.
4. Once connected, `duitlog` prints all your WhatsApp group JIDs (e.g. `120363012345678901@g.us`). Copy your expense group's JID into `.env` as `TARGET_GROUP_JID=...` and restart if you only want to track that specific group.

## Supported Message Formats
- `nasi padang 20k` → `Rp 20.000`
- `kopi susu 25rb` / `parkir 5 ribu` → `Rp 25.000` / `Rp 5.000`
- `indomaret 45.500` / `grabcar Rp 32.000` → `Rp 45.500` / `Rp 32.000`
- `sewa kos 1.5jt` / `1,5 juta` → `Rp 1.500.000`
- Multi-line messages (one item per line)

## Group Commands
- `!today` / `!hariini` — Show today's total expenses
- `!month` / `!bulan` — Show this month's total expenses
- `!recent` / `!terbaru` — Show the last 5 recorded expenses
- `!help` — Show usage help

## Keep Running 24/7
To keep `duitlog` running in the background across terminal closes or reboots, use `pm2`:
```bash
npm install -g pm2
pm2 start src/index.js --name duitlog
pm2 save
pm2 startup
```
