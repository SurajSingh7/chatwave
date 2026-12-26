"use client";

import { api } from "./api";

// Public address of this site, shown in the API docs and the integration guide.
// NEXT_PUBLIC_APP_URL if set, else the address the dashboard is opened on.
export function siteUrl() {
  return (process.env.NEXT_PUBLIC_APP_URL || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/+$/, "");
}

// 5-minute token for Socket.IO and uploads (sent as a header, so it also works behind proxies that drop cookies)
export async function directToken() {
  const { token } = await api("/auth/direct-token");
  return token;
}

// Uploads FormData with a progress report 0-100 (XHR, fetch has no upload progress). Resolves with the JSON answer.
export async function uploadDirect(path, form, onProgress) {
  const token = await directToken();
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api${path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let data = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        /* not JSON */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new Error(data.message || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("Upload failed. Check the connection and try again."));
    xhr.send(form);
  });
}
