// The moment between signing in and the dashboard: a quiet full-screen hand-off while the dashboard's data loads, so
// nobody lands on skeletons. The data starts loading as soon as the sign-in window opens (it's the same for everyone),
// so this usually shows for well under a second; it never waits more than ENTER_MAX_MS.
import type { QueryClient } from "@tanstack/react-query";
import { get } from "../lib/api";

export const ENTER_MIN_MS = 650;   // long enough to read as a deliberate step, not a flicker
export const ENTER_MAX_MS = 4000;  // a slow moment never traps anyone

// the dashboard's first screen: these keys match the hooks Pulse uses, so the page renders straight from cache
export function prefetchDashboard(qc: QueryClient) {
  return Promise.allSettled([
    qc.prefetchQuery({ queryKey: ["pulse"], queryFn: () => get("/pulse"), staleTime: 20_000 }),
    qc.prefetchQuery({ queryKey: ["flows", 1, false, "all"], queryFn: () => get("/flows?hours=1"), staleTime: 15_000 }),
    qc.prefetchQuery({ queryKey: ["home"], queryFn: () => get("/home"), staleTime: 60_000 }),
    qc.prefetchQuery({ queryKey: ["perp-signals"], queryFn: () => get("/perps/signals"), staleTime: 30_000 }),
  ]);
}

export function Entering({ leaving }: { leaving: boolean }) {
  return (
    <div role="status" aria-live="polite"
      className={`fixed inset-0 z-[110] grid place-items-center bg-bg transition-opacity duration-300 ease-out ${leaving ? "pointer-events-none opacity-0" : "opacity-100"}`}>
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(45,212,191,0.07),transparent_55%)]" />
      <div className="relative flex flex-col items-center motion-safe:animate-[enter-rise_500ms_ease-out_both]">
        <div className="relative grid size-[68px] place-items-center">
          <svg viewBox="0 0 68 68" className="absolute inset-0 motion-safe:animate-spin [animation-duration:1.4s]" aria-hidden>
            <circle cx="34" cy="34" r="32" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1.25" />
            <circle cx="34" cy="34" r="32" fill="none" stroke="var(--accent)" strokeWidth="1.25" strokeLinecap="round" strokeDasharray="34 168" />
          </svg>
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
            <path d="M14 5.5h13v5h-8v17h-5z" fill="var(--fg)" />
            <circle cx="7.5" cy="8" r="3.5" fill="var(--accent)" className="motion-safe:animate-pulse" />
          </svg>
        </div>
        <div className="mt-6 text-[13px] font-medium tracking-[-0.005em] text-fg">Signing you in</div>
        <div className="mt-1 text-[11.5px] text-fg-3">Preparing your dashboard</div>
      </div>
    </div>
  );
}
