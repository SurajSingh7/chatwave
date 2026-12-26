import bcrypt from "bcryptjs";
import User from "../modules/users/user.model.js";
import Role from "../modules/roles/role.model.js";
import { env } from "../config/env.js";

// The Super Admin comes from .env (ADMIN_EMAIL / ADMIN_PASSWORD). Email and password are synced on
// every start, so changing them in .env is how they are changed.
async function seedSuperAdmin() {
  const { email, password, username, name } = env.admin;
  const admin = await User.findOne({ isSuperAdmin: true });

  if (!admin) {
    await User.create({
      name,
      username,
      email,
      passwordHash: await bcrypt.hash(password, 12),
      isSuperAdmin: true,
    });
    console.log(`Super Admin created: ${email} (username: ${username})`);
    return;
  }

  let changed = false;
  if (admin.email !== email) {
    admin.email = email;
    changed = true;
  }
  if (!(await bcrypt.compare(password, admin.passwordHash))) {
    admin.passwordHash = await bcrypt.hash(password, 12);
    admin.tokenVersion += 1; // old logins stop working
    changed = true;
  }
  // Can never be disabled or demoted, even by editing the DB by hand
  if (!admin.active || admin.role) {
    admin.active = true;
    admin.role = null;
    changed = true;
  }
  if (changed) {
    await admin.save();
    console.log("Super Admin updated from .env");
  }
}

// One starter role, created only while there are no roles at all (deleting it later is respected)
async function seedDefaultRoles() {
  if (await Role.exists({})) return;
  await Role.create({ name: "Agent", permissions: ["inbox.view", "inbox.reply"] });
  console.log("Default role created: Agent");
}

export async function seed() {
  await seedSuperAdmin();
  await seedDefaultRoles();
}
