import Role from "./role.model.js";
import User from "../users/user.model.js";
import { PERMISSIONS, PERMISSION_KEYS, coversPermissions } from "./permissions.js";
import { HttpError } from "../../utils/httpError.js";

function cleanPermissions(input) {
  if (!Array.isArray(input)) throw new HttpError(400, "Permissions must be a list");
  const unknown = input.filter((p) => !PERMISSION_KEYS.includes(p));
  if (unknown.length) throw new HttpError(400, `Unknown permission: ${unknown.join(", ")}`);
  return [...new Set(input)];
}

async function findRole(id) {
  const role = await Role.findById(id);
  if (!role) throw new HttpError(404, "Role not found");
  return role;
}

export function listPermissions(_req, res) {
  res.json({ permissions: PERMISSIONS });
}

export async function listRoles(req, res) {
  const [roles, counts] = await Promise.all([
    Role.find().sort({ name: 1 }).collation({ locale: "en" }),
    User.aggregate([{ $match: { role: { $ne: null } } }, { $group: { _id: "$role", count: { $sum: 1 } } }]),
  ]);
  const countOf = new Map(counts.map((c) => [c._id.toString(), c.count]));
  res.json({
    roles: roles.map((role) => ({
      ...role.toJSON(),
      userCount: countOf.get(role.id) ?? 0,
      // A role with permissions you don't have yourself is read-only for you
      canManage: coversPermissions(req.user, role.permissions),
    })),
  });
}

export async function createRole(req, res) {
  const permissions = cleanPermissions(req.body?.permissions ?? []);
  if (!coversPermissions(req.user, permissions)) throw new HttpError(403, "You can't give permissions you don't have yourself");

  const role = await Role.create({ name: req.body?.name, permissions });
  res.status(201).json({ role });
}

export async function updateRole(req, res) {
  const role = await findRole(req.params.id);
  if (!coversPermissions(req.user, role.permissions)) {
    throw new HttpError(403, "This role has permissions you don't have, so you can't edit it");
  }

  if (req.body?.name !== undefined) role.name = req.body.name;
  if (req.body?.permissions !== undefined) {
    const permissions = cleanPermissions(req.body.permissions);
    if (!coversPermissions(req.user, permissions)) throw new HttpError(403, "You can't give permissions you don't have yourself");
    role.permissions = permissions;
  }
  await role.save();
  res.json({ role });
}

export async function deleteRole(req, res) {
  const role = await findRole(req.params.id);
  if (!coversPermissions(req.user, role.permissions)) {
    throw new HttpError(403, "This role has permissions you don't have, so you can't delete it");
  }

  const inUse = await User.countDocuments({ role: role._id });
  if (inUse) throw new HttpError(409, `${inUse} user(s) have this role. Give them another role first.`);

  await role.deleteOne();
  res.json({ message: "Role deleted" });
}
