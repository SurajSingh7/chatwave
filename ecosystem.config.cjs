// PM2 (production): npm run build, then `pm2 start ecosystem.config.cjs` (or `npm run pm2`).
// Exactly one instance in fork mode — never cluster mode or several copies on the same database:
// they would fight over the WhatsApp sessions and could send queued messages twice.
module.exports = {
  apps: [
    {
      name: "chatwave",
      script: "server.js",
      cwd: __dirname,
      exec_mode: "fork",
      instances: 1,
      autorestart: true,
      max_memory_restart: "1500M",
      kill_timeout: 10000, // time to close the WhatsApp connections cleanly
      env: { NODE_ENV: "production" },
    },
  ],
};
