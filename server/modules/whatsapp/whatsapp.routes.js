import { Router } from "express";
import { listStatuses, createAccount, updateAccount, removeAccount, connect, logout } from "./whatsapp.service.js";
import { allowedAccountIds } from "./access.js";
import User from "../users/user.model.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";

const router = Router();

router.use(requireAuth);

// Connection managers see every number (with QR / pairing code); others only the numbers they may use
router.get("/accounts", (req, res) => {
  const manager = req.permissions.has("connection.manage");
  res.json({
    accounts: manager ? listStatuses({ withSecrets: true }) : listStatuses({ ids: allowedAccountIds(req.user) }),
  });
});

const manage = requirePermission("connection.manage");

router.post("/accounts", manage, async (req, res) => {
  res.status(201).json({ account: await createAccount(req.body?.label) });
});

router.patch("/accounts/:id", manage, async (req, res) => {
  const { label, sendReadReceipts, queue } = req.body ?? {};
  res.json({ account: await updateAccount(req.params.id, { label, sendReadReceipts, queue }) });
});

router.delete("/accounts/:id", manage, async (req, res) => {
  await removeAccount(req.params.id);
  await User.updateMany({}, { $pull: { waAccounts: req.params.id } });
  res.json({ message: "Number removed" });
});

router.post("/accounts/:id/connect", manage, async (req, res) => {
  res.json({ account: await connect(req.params.id, { phone: req.body?.phone }) });
});

router.post("/accounts/:id/logout", manage, async (req, res) => {
  res.json({ account: await logout(req.params.id) });
});

export default router;
