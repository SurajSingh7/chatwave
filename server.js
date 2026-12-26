// ChatWave: one Node process for everything — the Next.js pages, the dashboard API (/api), the public API
// (/v1), live updates (Socket.IO), the WhatsApp connections, the send queue and the alert emails.
//
//   npm run dev     development (hot reload)
//   npm run build   then   npm start   production
//
// Run exactly ONE copy per database (no cluster mode): two copies would fight over the WhatsApp sessions
// and could send queued messages twice.
// env first: it reads .env and sets NODE_ENV (development with --dev, else production) before Next.js loads
import { env } from "./server/config/env.js";
import { createServer } from "node:http";
import next from "next";
import { connectDB } from "./server/config/db.js";
import { seed } from "./server/services/seed.service.js";
import { createApp } from "./server/app.js";
import { initRealtime } from "./server/realtime/io.js";
import { startWhatsApp, stopWhatsApp } from "./server/modules/whatsapp/whatsapp.service.js";
import { startQueue } from "./server/modules/queue/queue.service.js";
import { loadSettings } from "./server/modules/settings/settings.service.js";
import { startAlerts } from "./server/modules/alerts/alerts.service.js";

const dev = process.argv.includes("--dev");

async function start() {
  await connectDB();
  await seed();
  await loadSettings();

  const nextApp = next({ dev, dir: import.meta.dirname });
  await nextApp.prepare();
  const handleNext = nextApp.getRequestHandler();
  const upgradeNext = nextApp.getUpgradeHandler();

  const server = createServer(createApp(handleNext));
  const io = initRealtime(server);
  // Websocket upgrades: Socket.IO takes its own path, the rest (dev hot reload) goes to Next.js
  server.on("upgrade", (req, socket, head) => {
    if (!req.url.startsWith(io.path())) upgradeNext(req, socket, head);
  });

  server.listen(env.port, () => console.log(`ChatWave running on http://localhost:${env.port} (${dev ? "development" : "production"})`));

  await startWhatsApp();
  await startQueue();
  startAlerts();

  // Close the WhatsApp sockets cleanly on restart (sessions stay saved, no logout)
  const shutdown = async () => {
    await stopWhatsApp();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

start().catch((err) => {
  console.error("Failed to start:", err);
  process.exit(1);
});
