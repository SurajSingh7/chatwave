"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "@/lib/session";
import { workspaceHref, workspaceTabsFor } from "@/lib/nav";

// /n/<id> → the first tab this user may open
export default function WorkspaceIndex() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useSession();
  const first = workspaceTabsFor(user)[0]?.path;

  useEffect(() => {
    router.replace(first ? workspaceHref(id, first) : "/home");
  }, [first, id, router]);

  return null;
}
