import { redirect } from "next/navigation";

// proxy.js already sends "/" to /home or /login; this is only a fallback
export default function Home() {
  redirect("/home");
}
