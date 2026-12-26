import express from "express";
import cookieParser from "cookie-parser";
import authRoutes from "./modules/auth/auth.routes.js";
import usersRoutes from "./modules/users/users.routes.js";
import rolesRoutes from "./modules/roles/roles.routes.js";
import whatsappRoutes from "./modules/whatsapp/whatsapp.routes.js";
import inboxRoutes from "./modules/inbox/inbox.routes.js";
import queueRoutes from "./modules/queue/queue.routes.js";
import apiKeysRoutes from "./modules/apikeys/apikeys.routes.js";
import v1Routes from "./modules/apikeys/v1.routes.js";
import settingsRoutes from "./modules/settings/settings.routes.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";
import { env } from "./config/env.js";
import { MEDIA_ROUTE } from "./services/storage.service.js";

// One Express app in front of everything:
//   /api/*   dashboard API (cookie login)
//   /v1/*    public API for other apps (API keys)
//   /media/* media files when MEDIA_STORAGE=local
//   else     the Next.js pages (handleNext)
export function createApp(handleNext) {
  const app = express();
  app.set("trust proxy", 1); // behind Nginx / a load balancer: real client IP and https
  app.disable("x-powered-by");

  const api = express.Router();
  api.use(express.json({ limit: "1mb" }));
  api.use(cookieParser());
  api.get("/health", (_req, res) => res.json({ status: "ok", time: new Date().toISOString() }));
  api.use("/auth", authRoutes);
  api.use("/users", usersRoutes);
  api.use("/roles", rolesRoutes);
  api.use("/whatsapp", whatsappRoutes);
  api.use("/inbox", inboxRoutes);
  api.use("/queue", queueRoutes);
  api.use("/apikeys", apiKeysRoutes);
  api.use("/settings", settingsRoutes);
  api.use(notFound);
  api.use(errorHandler);
  app.use("/api", api);

  // Public API: own JSON parsing and error format
  const publicApi = express.Router();
  publicApi.use(express.json({ limit: "1mb" }));
  publicApi.use(v1Routes);
  publicApi.use(errorHandler);
  app.use("/v1", publicApi);

  // Local media: random file names (not guessable); "?download=1" saves the file instead of opening it
  if (env.media.storage === "local") {
    app.use(
      MEDIA_ROUTE,
      (req, res, next) => {
        if (req.query.download) {
          // Stored as "<random>-<original name>" or "<random>.<ext>": offer the original name, else "file.<ext>"
          const name = decodeURIComponent(req.path.split("/").pop()).replace(/^[0-9a-f]{32}-?/, "");
          res.attachment(!name || name.startsWith(".") ? `file${name}` : name);
        }
        next();
      },
      express.static(env.media.dir, { fallthrough: false, maxAge: "30d", immutable: true, index: false, dotfiles: "deny" }),
      // Missing file / outside the folder: a plain status, no error in the log (4 arguments = error handler)
      (err, _req, res, _next) => res.status(err.status === 403 ? 403 : 404).end()
    );
  }

  // Everything else: the Next.js app (pages, assets, proxy.js redirects)
  app.use((req, res) => handleNext(req, res));
  return app;
}
