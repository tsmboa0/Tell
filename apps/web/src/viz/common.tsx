// Shared chart plumbing: container size, tooltip, reduced-motion flag.
import { type ReactNode, useEffect, useRef, useState } from "react";

export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => { const r = e!.contentRect; setSize({ width: Math.floor(r.width), height: Math.floor(r.height) }); });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export function useReducedMotion(): boolean {
  const [r, setR] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    const f = () => setR(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f);
  }, []);
  return r;
}

export interface Tip { x: number; y: number; content: ReactNode }

/** Tooltip positioned inside a relative container; flips to stay in bounds. */
export function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const left = tip.x > width - 260 ? tip.x - 12 : tip.x + 12;
  return (
    <div role="tooltip" className="pointer-events-none absolute z-20 max-w-[260px] rounded-lg border border-line-2 bg-surface px-3 py-2 text-xs text-fg shadow-xl"
      style={{ left, top: tip.y + 12, transform: tip.x > width - 260 ? "translateX(-100%)" : undefined }}>
      {tip.content}
    </div>
  );
}

/** Read a CSS variable (for canvas drawing, which can't use var()). */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}

/** "Table view" toggle content for charts (PLAN.md §21 rule 6). */
export function TableToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} aria-pressed={open} className="min-h-8 rounded-md px-2 text-xs text-fg-3 hover:bg-surface-2 hover:text-fg-2">
      {open ? "Chart" : "Table"}
    </button>
  );
}
