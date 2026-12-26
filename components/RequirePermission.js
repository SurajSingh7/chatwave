"use client";

import Link from "next/link";
import { LockIcon } from "./Icons";
import { useSession } from "@/lib/session";

// Shows the page only when the user has the permission; otherwise a friendly "no access" note
export default function RequirePermission({ permission, children }) {
  const { can } = useSession();
  if (can(permission)) return children;

  return (
    <div className="grid min-h-[70dvh] place-items-center px-4 text-center">
      <div>
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-zinc-100 text-zinc-500">
          <LockIcon />
        </span>
        <p className="mt-4 font-semibold">You don&apos;t have access to this page</p>
        <p className="mt-1 text-sm text-zinc-500">Ask an admin if you need it.</p>
        <Link href="/home" className="btn-ghost mt-4 ring-1 ring-zinc-200">
          Go back
        </Link>
      </div>
    </div>
  );
}
