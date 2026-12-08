import "./index.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, Navigate, RouterProvider, useParams, useRouteError } from "react-router";
import { Layout } from "./components/Layout";
import { Protected } from "./components/Protected";
import { Card, Empty, Skeleton } from "./components/ui";
import Home from "./home/Home";
import Pulse from "./pages/Pulse";
import { useAuth } from "./lib/auth";

void useAuth.getState().load();   // restore the session (httpOnly cookie) on start

const Signals = lazy(() => import("./pages/Signals"));
const Signal = lazy(() => import("./pages/Signal"));
const Markets = lazy(() => import("./pages/Markets"));
const MarketIntel = lazy(() => import("./intel/MarketIntel"));
const WalletIntel = lazy(() => import("./intel/WalletIntel"));
const PerpIntel = lazy(() => import("./intel/PerpIntel"));
const Leaderboard = lazy(() => import("./pages/Leaderboard"));
const Ledger = lazy(() => import("./pages/Ledger"));
const Portfolio = lazy(() => import("./pages/Portfolio"));
const ApiKeys = lazy(() => import("./pages/ApiKeys"));
const SearchPage = lazy(() => import("./pages/SearchPage"));

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false } } });

const page = (el: React.ReactNode) => <Suspense fallback={<Skeleton className="h-96" />}>{el}</Suspense>;

function NotFound() {
  return <Card><Empty title="Page not found" action={<Link to="/pulse" className="text-sm text-accent hover:underline">Back to Pulse</Link>}>The link may be wrong, or the market or wallet isn't indexed yet.</Empty></Card>;
}
/** Old /wallets/:address and /markets/:id links open the new pages. */
function Moved({ to }: { to: "w" | "m" }) {
  const { address, id } = useParams();
  return <Navigate to={`/${to}/${encodeURIComponent(address ?? id ?? "")}${window.location.search}`} replace />;
}
function RouteError() {
  const e = useRouteError() as Error;
  return <Card className="m-6"><Empty title="Something broke on this page" action={<Link to="/pulse" className="text-sm text-accent hover:underline">Back to Pulse</Link>}>{e?.message}</Empty></Card>;
}

const router = createBrowserRouter([
  { path: "/", element: <Home />, errorElement: <RouteError /> },
  {
  element: <Layout />, errorElement: <RouteError />,
  children: [
    { path: "pulse", element: <Protected title="the dashboard"><Pulse /></Protected> },
    { path: "signals", element: <Protected title="Signals">{page(<Signals />)}</Protected> },
    { path: "signals/:id", element: page(<Signal />) },
    { path: "markets", element: <Protected title="Markets">{page(<Markets />)}</Protected> },
    { path: "markets/:id", element: <Moved to="m" /> },
    { path: "m", element: page(<SearchPage kind="market" />) },
    { path: "m/:id", element: page(<MarketIntel />) },
    { path: "w", element: page(<SearchPage kind="wallet" />) },
    { path: "p", element: page(<SearchPage kind="perp" />) },
    { path: "portfolio", element: <Protected title="your portfolio">{page(<Portfolio />)}</Protected> },
    { path: "api-keys", element: <Protected title="API keys">{page(<ApiKeys />)}</Protected> },
    { path: "w/:address", element: page(<WalletIntel />) },
    { path: "p/:market", element: page(<PerpIntel />) },
    { path: "wallets/:address", element: <Moved to="w" /> },
    { path: "leaderboard", element: <Protected title="the Leaderboard">{page(<Leaderboard />)}</Protected> },
    { path: "ledger", element: page(<Ledger />) },
    { path: "*", element: <NotFound /> },
  ],
}], { basename: import.meta.env.BASE_URL.replace(/\/$/, "") });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider>
  </StrictMode>,
);

// once the app is idle, fetch the detail pages' code, so the first click into a market, wallet, perp or signal
// doesn't wait for it
setTimeout(() => {
  const idle = (window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 0));
  idle(() => { void import("./intel/MarketIntel"); void import("./pages/Signal"); void import("./intel/PerpIntel"); void import("./intel/WalletIntel"); });
}, 2500);
