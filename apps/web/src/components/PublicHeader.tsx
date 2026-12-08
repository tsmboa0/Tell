// The signed-out header, shared by the homepage (overlaid on the hero) and every app page a signed-out visitor opens,
// so the navigation never changes under them. Signed in, the app shows the dashboard's header instead (Layout).
import { Check, Languages, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { AccountMenu } from "./AccountMenu";
import { Logo } from "./Layout";

const LINKS: Array<[string, string]> = [["Product", "#product"], ["Signals", "/signals"], ["Portfolio", "/portfolio"], ["Ledger", "/ledger"], ["API", "#api"], ["Methodology", "#methodology"]];

export function LanguageMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Language" className="grid size-8 place-items-center rounded-md text-fg-3 transition hover:bg-surface-2 hover:text-fg">
        <Languages className="size-4" aria-hidden />
      </button>
      {open && (
        <ul className="absolute right-0 top-10 z-40 w-44 rounded-lg border border-line-2 bg-surface p-1 text-[13px] shadow-2xl" role="menu">
          {[["English", true], ["Español", false], ["Português", false], ["中文", false], ["日本語", false]].map(([l, on]) => (
            <li key={l as string}><button role="menuitem" disabled={!on} onClick={() => setOpen(false)}
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left ${on ? "text-fg hover:bg-surface-2" : "cursor-default text-fg-3"}`}>
              {l as string}{on ? <Check className="size-3.5 text-accent" aria-hidden /> : <span className="text-[10px] uppercase tracking-wider">soon</span>}
            </button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function PublicHeader({ overlay = false, onSearch }: { overlay?: boolean; onSearch: () => void }) {
  const link = "rounded-md px-3 py-2 text-fg-3 transition-colors hover:text-fg";
  return (
    <header className={overlay ? "absolute inset-x-0 top-0 z-30" : "sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur"}>
      <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-8 px-8 text-[13.5px]">
        <Link to="/" className="rounded-md"><Logo /></Link>
        <nav aria-label="Main" className="flex items-center gap-1">
          {LINKS.map(([label, to]) =>
            to.startsWith("#")
              ? overlay ? <a key={label} href={to} className={link}>{label}</a> : <Link key={label} to={`/${to}`} className={link}>{label}</Link>
              : <Link key={label} to={to} className={link}>{label}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={onSearch}
            className="mr-1 flex h-8 w-[260px] items-center gap-2 rounded-md border border-line-2/80 bg-surface/50 px-2.5 text-[12.5px] text-fg-3 backdrop-blur transition hover:border-fg-3 hover:text-fg-2">
            <Search className="size-3.5" aria-hidden /><span className="flex-1 text-left">Search markets, perps, wallets</span>
            <kbd className="rounded border border-line-2 px-1 font-mono text-[10px] leading-4">/</kbd>
          </button>
          <LanguageMenu />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
