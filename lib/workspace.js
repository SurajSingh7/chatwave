"use client";

import { createContext, useContext } from "react";

// The WhatsApp number whose workspace is open (/n/<id>/...), shared with the tab pages
export const WorkspaceContext = createContext(null);

export function useWorkspaceAccount() {
  const account = useContext(WorkspaceContext);
  if (!account) throw new Error("useWorkspaceAccount must be used inside the workspace layout");
  return account;
}
