import { Suspense } from "react";
import AppShell from "@/components/AppShell";
import { SessionProvider } from "@/lib/session";
import { WhatsAppProvider } from "@/lib/whatsapp";

// Everything behind login renders in the browser (it reads the session and the URL), so it sits
// behind one Suspense boundary; dynamic routes like /n/[id] need that for usePathname/useParams.
// AppShell holds back the pages until the session loads in the browser, so the server never renders
// them and Next.js can't validate instant navigation here; opt this group out instead of getting a
// "segment dropped from rendering" insight on every page.
export const instant = false;

export default function ProtectedLayout({ children }) {
  return (
    <SessionProvider>
      <WhatsAppProvider>
        <Suspense fallback={<Spinner />}>
          <AppShell>{children}</AppShell>
        </Suspense>
      </WhatsAppProvider>
    </SessionProvider>
  );
}

function Spinner() {
  return (
    <div className="grid flex-1 place-items-center">
      <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-brand-700 border-t-transparent" />
    </div>
  );
}
