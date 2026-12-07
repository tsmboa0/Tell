// Wallet address chip: identity glyph, short address, link to the profile, copy button.
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { short } from "../lib/format";

function hash(s: string): number[] {
  // FNV-1a, expanded to 16 bytes: deterministic, so a wallet always gets the same glyph
  const out: number[] = []; let h = 2166136261;
  for (let r = 0; r < 16; r++) { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) + r; h = Math.imul(h, 16777619); } out.push((h >>> 0) & 255); }
  return out;
}

/**
 * Identity glyph: 8 spokes from the address (so the same wallet always looks the same), and an outer ring whose
 * length is the wallet's skill percentile when we have one. The spokes are identity only; they encode no stats yet.
 */
export function Glyph({ address, skill, size = 18 }: { address: string; skill?: number | null; size?: number }) {
  const b = hash(address); const c = size / 2; const R = size / 2 - 2;
  const hue = Math.round((b[0]! / 255) * 360);
  const pts = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2; const len = R * (0.35 + (b[i + 1]! / 255) * 0.6);
    return `${(c + Math.cos(a) * len).toFixed(2)},${(c + Math.sin(a) * len).toFixed(2)}`;
  }).join(" ");
  const ring = 2 * Math.PI * (R + 1);
  return (
    <svg width={size} height={size} aria-hidden className="shrink-0">
      <circle cx={c} cy={c} r={R + 1} fill="none" stroke="var(--surface-3)" strokeWidth={1.5} />
      {skill != null && <circle cx={c} cy={c} r={R + 1} fill="none" stroke="var(--accent)" strokeWidth={1.5}
        strokeDasharray={`${ring * skill} ${ring}`} transform={`rotate(-90 ${c} ${c})`} />}
      <polygon points={pts} fill={`hsl(${hue} 45% 55% / 0.55)`} stroke={`hsl(${hue} 50% 62%)`} strokeWidth={0.75} />
    </svg>
  );
}

export function Addr({ address, skill, link = true, n = 4, className = "" }: { address: string | null | undefined; skill?: number | null; link?: boolean; n?: number; className?: string }) {
  const [copied, setCopied] = useState(false);
  if (!address) return <span className="text-fg-3">–</span>;
  const copy = async () => { try { await navigator.clipboard.writeText(address); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* clipboard blocked */ } };
  const label = <span className="num text-[13px]">{short(address, n)}</span>;
  return (
    <span className={`group inline-flex items-center gap-1.5 ${className}`}>
      <Glyph address={address} skill={skill} />
      {link ? <Link to={`/w/${address}`} className="text-fg-2 hover:text-accent hover:underline underline-offset-2" title={address}>{label}</Link> : <span title={address}>{label}</span>}
      <button onClick={copy} aria-label={copied ? "Copied" : "Copy address"} className="-m-2 p-2 text-fg-3 opacity-60 hover:text-fg group-hover:opacity-100">
        {copied ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
      </button>
    </span>
  );
}

export function SkillText({ pct }: { pct: number | null | undefined }) {
  if (pct == null) return <span className="text-fg-3">–</span>;
  const top = Math.max(1, Math.round((1 - pct) * 100));
  return <span className={pct >= 0.9 ? "font-medium text-accent" : pct >= 0.75 ? "text-fg" : "text-fg-3"}>top {top}%</span>;
}
