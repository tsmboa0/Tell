// Centered sign-in dialog over a blurred page: Google, or a wallet (Solana via the Wallet Standard, EVM via EIP-6963).
// Wallet sign-in signs a one-time message: no transaction, no fees.
import { ArrowLeft, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Entering, ENTER_MAX_MS, ENTER_MIN_MS, prefetchDashboard } from "./Entering";
import { useAuth } from "../lib/auth";
import { type DetectedWallet, detectWallets, onWalletsChange } from "../lib/wallets";
import { Logo } from "./Layout";

const BASE = import.meta.env.BASE_URL;

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.3-.4-3.5z" />
    </svg>
  );
}

function WalletStack() {
  return (
    <span className="flex items-center" aria-hidden>
      {["phantom", "solflare", "metamask"].map((w, i) => (
        <img key={w} src={`${BASE}brand/wallets/${w}.png`} alt="" className="size-5 rounded-[6px] ring-2 ring-surface" style={{ marginLeft: i ? -5 : 0, zIndex: 3 - i }} />
      ))}
      <span className="-ml-[5px] grid size-5 place-items-center rounded-[6px] bg-surface-3 text-[11px] leading-none text-fg-2 ring-2 ring-surface">+</span>
    </span>
  );
}

const INSTALL = [
  { name: "Phantom", icon: "phantom", url: "https://phantom.com/download", chain: "Solana" },
  { name: "Solflare", icon: "solflare", url: "https://solflare.com/download", chain: "Solana" },
  { name: "MetaMask", icon: "metamask", url: "https://metamask.io/download", chain: "Polygon / EVM" },
];

export function SignInModal() {
  const { modal, closeSignIn, signInWithGoogle, signInWithWallet, user, entering, setEntering } = useAuth();
  const nav = useNavigate(); const qc = useQueryClient();
  const [view, setView] = useState<"main" | "wallets">("main");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [wallets, setWallets] = useState<DetectedWallet[]>([]);
  const [showAll, setShowAll] = useState(false);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!modal.open) return;
    setView("main"); setError(null); setBusy(null); setShowAll(false);
    const prev = document.activeElement as HTMLElement | null;
    setTimeout(() => first.current?.focus(), 0);
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") closeSignIn(); };
    window.addEventListener("keydown", k); document.body.style.overflow = "hidden";
    setWallets(detectWallets());
    if (!useAuth.getState().user) void prefetchDashboard(qc);   // same for everyone: ready by the time sign-in finishes
    const off = onWalletsChange(() => setWallets(detectWallets()));
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; off(); prev?.focus?.(); };
  }, [modal.open, closeSignIn, qc]);

  if (!modal.open) return entering ? <Entering leaving={entering === "out"} /> : null;
  const linking = !!user;   // already signed in: this connects a wallet to the account
  // signed in: the dashboard, unless they were headed somewhere. A short hand-off screen covers the page until its data
  // is in (at least ENTER_MIN_MS so it doesn't flicker, at most ENTER_MAX_MS); linking a wallet just closes the window.
  const done = async () => {
    const next = modal.next ?? "/pulse"; closeSignIn();
    if (linking) { nav(next); return; }
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    setEntering("in"); const t0 = Date.now();
    await Promise.race([next.startsWith("/pulse") ? prefetchDashboard(qc) : Promise.resolve(), wait(ENTER_MAX_MS)]);
    await wait(Math.max(0, ENTER_MIN_MS - (Date.now() - t0)));
    nav(next);
    await wait(300);   // let the page paint underneath, then fade the screen away
    setEntering("out"); await wait(320); setEntering(null);
  };
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key); setError(null);
    try { await fn(); void done(); }
    catch (e) { setError((e as Error).message.replace(/^.*User rejected.*$/i, "You declined the request in your wallet.")); }
    finally { setBusy(null); }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" onMouseDown={() => !busy && closeSignIn()}>
      <div aria-hidden className="absolute inset-0 bg-bg/60 backdrop-blur-md" />
      <div role="dialog" aria-modal="true" aria-labelledby="signin-title" onMouseDown={(e) => e.stopPropagation()}
        className="slide-in relative w-full max-w-[380px] rounded-2xl border border-line-2/80 bg-surface p-7 shadow-2xl shadow-black/50">
        <button onClick={closeSignIn} aria-label="Close" className="absolute right-3 top-3 grid size-9 place-items-center rounded-lg text-fg-3 hover:bg-surface-2 hover:text-fg"><X className="size-4" aria-hidden /></button>
        {view === "wallets" && (
          <button onClick={() => { setView("main"); setError(null); }} aria-label="Back" className="absolute left-3 top-3 grid size-9 place-items-center rounded-lg text-fg-3 hover:bg-surface-2 hover:text-fg"><ArrowLeft className="size-4" aria-hidden /></button>
        )}
        <div className={view === "wallets" ? "pl-8" : ""}><Logo /></div>

        {view === "main" ? (
          <>
            <h2 id="signin-title" className="mt-6 font-display text-[22px] font-normal tracking-[-0.02em] text-fg">
              {linking ? "Connect a wallet" : modal.mode === "signup" ? "Create your Tell account" : "Sign in to Tell"}
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-3">
              {linking ? "Link a wallet to your account to go Pro or see your own positions." : "Real-time signals, alerts and watchlists. Connect a wallet later to go Pro or see your own positions."}
            </p>
            <div className="mt-6 space-y-2.5">
              {!linking && (
                <button ref={first} disabled={!!busy} onClick={() => run("google", signInWithGoogle)}
                  className="flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-line-2 bg-surface-2/50 text-[14px] text-fg transition hover:border-fg-3 hover:bg-surface-2 disabled:opacity-60">
                  {busy === "google" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <GoogleG />}Continue with Google
                </button>
              )}
              <button ref={linking ? first : undefined} disabled={!!busy} onClick={() => { setView("wallets"); setError(null); }}
                className="flex h-11 w-full items-center justify-between rounded-lg border border-line-2 bg-surface-2/50 px-4 text-[14px] text-fg transition hover:border-fg-3 hover:bg-surface-2 disabled:opacity-60">
                <span>Connect a wallet</span><WalletStack />
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="signin-title" className="mt-6 font-display text-[22px] font-normal tracking-[-0.02em] text-fg">Choose a wallet</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-3">You'll sign a one-time message to prove it's yours. No transaction, no fees.</p>
            {(() => {
              const CAP = 6;
              const shown = showAll || wallets.length <= CAP + 1 ? wallets : wallets.slice(0, CAP);
              const hidden = wallets.length - shown.length;
              const install = INSTALL.filter((x) => !wallets.some((w) => w.name.toLowerCase().includes(x.name.toLowerCase())));
              return (
                <>
                  {wallets.length > 0 && (
                    <ul className="mt-5 grid grid-cols-4 gap-2">
                      {shown.map((w) => (
                        <li key={w.id}>
                          <button disabled={!!busy} onClick={() => run(w.id, () => signInWithWallet(w))} title={w.name}
                            className="relative flex h-[78px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-line-2/80 bg-surface-2/40 px-1 transition hover:border-fg-3 hover:bg-surface-2 disabled:opacity-60">
                            {w.icon ? <img src={w.icon} alt="" className={`size-8 rounded-[9px] transition ${busy === w.id ? "opacity-30" : ""}`} /> : <span className="size-8 rounded-[9px] bg-surface-3" />}
                            {busy === w.id && <Loader2 className="absolute top-[18px] size-5 animate-spin text-fg" aria-hidden />}
                            <span className="w-full truncate text-center text-[11.5px] text-fg-2">{w.name.replace(/\s*Wallet$/, "")}</span>
                          </button>
                        </li>
                      ))}
                      {hidden > 0 && (
                        <li>
                          <button onClick={() => setShowAll(true)} aria-label={`Show ${hidden} more wallets`}
                            className="flex h-[78px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-2 text-fg-2 transition hover:border-fg-3 hover:text-fg">
                            <span className="grid size-8 place-items-center rounded-[9px] bg-surface-3 text-[13px] font-medium">+{hidden}</span>
                            <span className="text-[11.5px]">More</span>
                          </button>
                        </li>
                      )}
                    </ul>
                  )}
                  {!wallets.length && <p className="mt-4 text-[13px] text-fg-3">No wallet found in this browser. Install one to continue:</p>}
                  {install.length > 0 && (
                    <div className={`${wallets.length ? "mt-5 border-t border-line pt-4" : "mt-3"} flex flex-wrap gap-2`}>
                      {install.map((x) => (
                        <a key={x.name} href={x.url} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-md border border-line px-2 py-1 text-[12px] text-fg-2 hover:border-line-2 hover:text-fg">
                          <img src={`${BASE}brand/wallets/${x.icon}.png`} alt="" className="size-4 rounded" />Get {x.name}
                        </a>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </>
        )}

        {error && <p role="alert" className="mt-4 rounded-lg border border-crit/30 bg-crit/10 px-3 py-2 text-[12.5px] text-crit">{error}</p>}
        <div className="mt-6 flex items-center justify-between border-t border-line pt-4 text-[12px] text-fg-3">
          <span>No email or password needed.</span>

        </div>
      </div>
    </div>
  );
}
