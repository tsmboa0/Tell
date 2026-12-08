// Pages that need a signed-in user. Signed out, the real page shows blurred behind a small sign-in pill (the same
// treatment as the market page's locked panels) and sign-in opens straight away; cancelling it goes to the homepage.
// After signing in, the visitor lands on the page they asked for.
// Public on purpose: the homepage, search, market / wallet / perps pages (they have their own signed-out view), the
// Ledger and individual signals (anyone must be able to verify the record).
import { ArrowUpRight, Lock } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { useAuth } from "../lib/auth";
import { Skeleton } from "./ui";

export function Protected({ title, children }: { title: string; children: ReactNode }) {
  const user = useAuth((s) => s.user); const ready = useAuth((s) => s.ready);
  const openSignIn = useAuth((s) => s.openSignIn); const modalOpen = useAuth((s) => s.modal.open);
  const loc = useLocation(); const nav = useNavigate(); const here = `${loc.pathname}${loc.search}`;
  const wasOpen = useRef(false);
  useEffect(() => { if (ready && !user) openSignIn(here); }, [ready, user]); // eslint-disable-line react-hooks/exhaustive-deps
  // the sign-in window closed without a sign-in: this page isn't available, so go home
  useEffect(() => {
    if (!ready || user) return;
    if (wasOpen.current && !modalOpen) nav("/");
    wasOpen.current = modalOpen;
  }, [modalOpen, ready, user, nav]);
  if (!ready) return <div className="space-y-4"><Skeleton className="h-28 rounded-2xl" /><Skeleton className="h-[420px] rounded-2xl" /></div>;
  if (user) return <>{children}</>;
  return (
    <div className="relative">
      <div aria-hidden className="pointer-events-none select-none opacity-60 blur-[5px]">{children}</div>
      <div className="absolute inset-0 z-10">
        <div className="sticky top-[40vh] flex justify-center">
          <button onClick={() => openSignIn(here)}
            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#0c1219]/90 px-4 py-2 text-[13px] text-fg shadow-[0_12px_40px_-12px_rgba(0,0,0,0.9)] backdrop-blur transition hover:border-accent/40">
            <Lock className="size-3.5 text-accent" />Sign in to open {title}<ArrowUpRight className="size-3.5 text-fg-3" />
          </button>
        </div>
      </div>
    </div>
  );
}
