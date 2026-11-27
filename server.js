const express = require("express");
const path = require("path");
const fs = require("fs");
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason } = require("@whiskeysockets/baileys");
const pino = require("pino");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const pending = new Map();

app.post("/api/code", async (req, res) => {
  const num = String(req.body.number || "").replace(/\D/g, "");
  if (!num || num.length < 8) return res.status(400).json({ error: "الرقم غلط" });
  if (pending.has(num)) return res.status(429).json({ error: "في طلب شغال لنفس الرقم، استنى شوية" });
  pending.set(num, true);
  const dir = path.join(__dirname, "sessions", num);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  try {
    const { state, saveCreds } = await useMultiFileAuthState(dir);
    const { version } = await fetchLatestBaileysVersion();
    const sock = makeWASocket({ version, logger: pino({ level: "silent" }), printQRInTerminal: false, auth: state, browser: ["Ubuntu", "Chrome", "20.0.04"] });
    sock.ev.on("creds.update", saveCreds);
    let answered = false;
    const timer = setTimeout(() => { if (!answered) { answered = true; pending.delete(num); res.status(500).json({ error: "محصلش رد، جرب تاني" }); } }, 20000);
    sock.ev.on("connection.update", async (u) => {
      if (!answered && (u.qr || u.connection === "connecting") && !sock.authState.creds.registered) {
        answered = true; clearTimeout(timer);
        try {
          const code = await sock.requestPairingCode(num);
          res.json({ code });
        } catch (e) { res.status(500).json({ error: "فشل إنشاء الكود" }); }
      }
      if (u.connection === "open") console.log("اتربط رقم:", num);
      if (u.connection === "close") {
        pending.delete(num);
        const code = u.lastDisconnect?.error?.output?.statusCode;
        if (code === DisconnectReason.loggedOut) fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  } catch (e) {
    pending.delete(num);
    res.status(500).json({ error: "حصل خطأ في السيرفر" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("شغال على بورت " + PORT));
