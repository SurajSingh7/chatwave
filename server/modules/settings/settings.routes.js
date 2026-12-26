import { Router } from "express";
import { getSettings, updateSettings, MEDIA_MAX_MB } from "./settings.service.js";
import { isMailConfigured } from "../alerts/mailer.js";
import { sendTestEmail } from "../alerts/alerts.service.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { env } from "../../config/env.js";

// App-wide settings: alert emails and media limits (settings.manage)
const router = Router();
router.use(requireAuth, requirePermission("settings.manage"));

const present = (doc) => ({
  alerts: doc.alerts,
  mediaLimitsMb: doc.mediaLimitsMb,
  mediaMaxMb: MEDIA_MAX_MB,
  mailConfigured: isMailConfigured,
  defaultRecipient: env.admin.email,
});

router.get("/", (_req, res) => {
  res.json(present(getSettings()));
});

router.patch("/", async (req, res) => {
  res.json(present(await updateSettings(req.body ?? {})));
});

router.post("/test-email", async (req, res) => {
  await sendTestEmail(req.user);
  res.json({ message: "Test email sent" });
});

export default router;
