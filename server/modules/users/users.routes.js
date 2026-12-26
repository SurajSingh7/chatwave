import { Router } from "express";
import { listUsers, formOptions, createUser, updateUser, resetPassword, deleteUser } from "./users.controller.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";

const router = Router();

router.use(requireAuth, requirePermission("users.manage"));
router.get("/", listUsers);
router.get("/options", formOptions);
router.post("/", createUser);
router.patch("/:id", updateUser);
router.post("/:id/password", resetPassword);
router.delete("/:id", deleteUser);

export default router;
