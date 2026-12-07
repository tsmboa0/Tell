// Shared bits for landing sections: section header, in-view hook.
import { type ReactNode, useEffect, useRef, useState } from "react";

export function SectionHead({ eyebrow, title, sub, center = false, right, small = false }: { eyebrow: string; title: ReactNode; sub?: ReactNode; center?: boolean; right?: ReactNode; small?: boolean }) {
  return (
    <div className={`${small ? "mb-9" : "mb-12"} flex gap-6 ${center ? "flex-col items-center text-center" : "flex-wrap items-end justify-between"}`}>
      <div className={center ? "max-w-[680px]" : "max-w-[640px]"}>
        <p className={`mb-4 inline-flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.18em] text-fg-3 ${center ? "justify-center" : ""}`}>
          <span className="size-1.5 rounded-full bg-accent" aria-hidden />{eyebrow}
        </p>
        <h2 className={`font-display font-normal leading-[1.08] tracking-[-0.03em] text-fg ${small ? "text-[clamp(24px,2.3vw,32px)]" : "text-[clamp(30px,3.2vw,44px)]"}`}>{title}</h2>
        {sub && <p className={`mt-3 leading-[1.65] text-fg-2 ${small ? "text-[14px]" : "text-[15.5px]"}`}>{sub}</p>}
      </div>
      {right}
    </div>
  );
}

/** True once the element has been on screen (and while it is, if `live`). */
export function useInView<T extends Element>(live = true, threshold = 0.3): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const io = new IntersectionObserver(([e]) => { if (e!.isIntersecting) setInView(true); else if (live) setInView(false); }, { threshold });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [live, threshold]);
  return [ref, inView];
}

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
