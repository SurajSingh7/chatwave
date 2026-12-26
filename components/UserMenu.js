"use client";

import { useRouter } from "next/navigation";
import Menu, { MenuItem } from "./Menu";
import Avatar from "./Avatar";
import { LogoutIcon, UserIcon } from "./Icons";
import { useSession } from "@/lib/session";
import { logout } from "@/lib/api";

// Avatar in the header: Profile + Log out
export default function UserMenu() {
  const router = useRouter();
  const { user } = useSession();

  return (
    <Menu label="Account menu" className="rounded-full transition hover:opacity-85" trigger={<Avatar name={user.name} size="h-9 w-9 text-xs" />}>
      {(close) => (
        <>
          <div className="border-b border-zinc-100 px-4 pt-1.5 pb-2.5">
            <p className="truncate text-sm font-semibold">{user.name}</p>
            <p className="truncate text-xs text-zinc-500">{user.isSuperAdmin ? "Super Admin" : (user.role?.name ?? "No role")}</p>
          </div>
          <MenuItem
            onClick={() => {
              close();
              router.push("/profile");
            }}
          >
            <UserIcon size={18} /> Profile
          </MenuItem>
          <MenuItem danger onClick={logout}>
            <LogoutIcon size={18} /> Log out
          </MenuItem>
        </>
      )}
    </Menu>
  );
}
