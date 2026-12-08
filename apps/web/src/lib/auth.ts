// Session state and sign-in flows (Google popup, wallet message signing). The server owns the session (httpOnly cookie);
// this store mirrors /auth/me and drives the sign-in modal.
import { useNavigate } from "react-router";
import { create } from "zustand";
import type { DetectedWallet } from "./wallets";

export interface User { id: string; name: string | null; email: string | null; avatar_url: string | null; plan: string; identities: Array<{ kind: string; subject: string }> }

const API = `${import.meta.env.BASE_URL}api/auth`;

async function post<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Sign-in failed (${r.status})`);
  return j as T;
}

interface AuthState {
  user: User | null;
  ready: boolean;
  modal: { open: boolean; next: string | null; mode: "signin" | "signup" };
  load: () => Promise<void>;
  openSignIn: (next?: string | null, mode?: "signin" | "signup") => void;
  closeSignIn: () => void;
  // the hand-off screen between signing in and the page (components/Entering.tsx)
  entering: null | "in" | "out";
  setEntering: (v: null | "in" | "out") => void;
  signInWithGoogle: () => Promise<User>;
  signInWithWallet: (w: DetectedWallet) => Promise<User>;
  signOut: () => Promise<void>;
}

let googleClientId: string | null | undefined;
async function googleConfig(): Promise<string | null> {
  if (googleClientId === undefined) googleClientId = ((await (await fetch(`${API}/config`)).json()) as { google_client_id: string | null }).google_client_id;
  return googleClientId;
}

function loadGoogleScript(): Promise<void> {
  const w = window as unknown as { google?: { accounts?: { oauth2?: unknown } } };
  if (w.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => resolve(); s.onerror = () => reject(new Error("Couldn't load Google sign-in. Check your connection or ad blocker."));
    document.head.appendChild(s);
  });
}

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  ready: false,
  modal: { open: false, next: null, mode: "signin" },
  entering: null,
  setEntering: (entering) => set({ entering }),

  load: async () => {
    try { const r = await fetch(`${API}/me`, { credentials: "same-origin" }); const j = await r.json(); set({ user: j.user ?? null, ready: true }); }
    catch { set({ ready: true }); }
  },
  openSignIn: (next = null, mode = "signin") => set({ modal: { open: true, next, mode } }),
  closeSignIn: () => set((s) => ({ modal: { ...s.modal, open: false } })),

  signInWithGoogle: async () => {
    const clientId = await googleConfig();
    if (!clientId) throw new Error("Google sign-in isn't switched on yet. Use a wallet for now.");
    await loadGoogleScript();
    const token = await new Promise<string>((resolve, reject) => {
      const g = (window as unknown as { google: { accounts: { oauth2: { initTokenClient: (o: unknown) => { requestAccessToken: () => void } } } } }).google;
      const client = g.accounts.oauth2.initTokenClient({
        client_id: clientId, scope: "openid email profile",
        callback: (r: { access_token?: string; error?: string }) => (r.access_token ? resolve(r.access_token) : reject(new Error(r.error ?? "Google sign-in was cancelled."))),
        error_callback: (e: { type?: string }) => reject(new Error(e?.type === "popup_closed" ? "Google sign-in was cancelled." : "Google sign-in was blocked. Allow pop-ups and try again.")),
      });
      client.requestAccessToken();
    });
    const { user } = await post<{ user: User }>("/google", { access_token: token });
    set({ user }); return user;
  },

  signInWithWallet: async (w) => {
    const { address, sign } = await w.connect();
    const { message } = await post<{ message: string }>("/nonce", { address, chain: w.chain });
    const signature = await sign(message);
    const { user } = await post<{ user: User }>("/wallet", { address, chain: w.chain, message, signature });
    set({ user }); return user;
  },

  signOut: async () => { await post("/logout", {}); set({ user: null }); void get().load(); },
}));

/** Go to a page that needs an account: navigate if signed in, else ask to sign in first. */
export function useRequireAuth() {
  const nav = useNavigate();
  const { user, openSignIn } = useAuth();
  return (path: string) => (user ? nav(path) : openSignIn(path));
}

/** Short label for the signed-in user: name, email or wallet. */
export function userLabel(u: User): string {
  if (u.name) return u.name;
  if (u.email) return u.email;
  const w = u.identities.find((i) => i.kind !== "google")?.subject;
  return w ? `${w.slice(0, 4)}…${w.slice(-4)}` : "Account";
}
