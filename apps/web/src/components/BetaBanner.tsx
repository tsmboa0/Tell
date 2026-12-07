// A thin, dismissible beta notice at the very top of every page. The choice is remembered per message version: change
// BETA_KEY when the message changes and it shows once more. While visible it sets --beta-h so full-height heroes can
// subtract it.
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

const BETA_KEY = "tell-beta-banner-v1";
const H = 32;

export function BetaBanner() {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(BETA_KEY) !== "hidden"; } catch { return true; } });
  useEffect(() => {
    document.documentElement.style.setProperty("--beta-h", open ? `${H}px` : "0px");
    return () => { document.documentElement.style.setProperty("--beta-h", "0px"); };
  }, [open]);
  if (!open) return null;
  const hide = () => { setOpen(false); try { localStorage.setItem(BETA_KEY, "hidden"); } catch { /* private mode */ } };
  return (
    <div role="status" className="relative z-40 flex items-center justify-center gap-2 border-b border-accent/15 bg-[linear-gradient(90deg,rgba(45,212,191,0.04),rgba(45,212,191,0.10),rgba(45,212,191,0.04))] px-10 text-[12px] text-fg-2" style={{ height: H }}>
      <span className="rounded-full border border-accent/40 px-1.5 py-px font-mono text-[9.5px] font-semibold uppercase tracking-[0.14em] text-accent">Beta</span>
      <span className="truncate">Tell is in beta: signals are experimental and may be inaccurate.</span>
      <Link to="/ledger" className="hidden shrink-0 text-accent/90 hover:text-accent hover:underline sm:inline">How we grade signals →</Link>
      <button onClick={hide} aria-label="Hide this notice" className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-md text-fg-3 transition hover:bg-white/[0.06] hover:text-fg">
        <X className="size-3.5" />
      </button>
    </div>
  );
}
