import { Loader2 } from "lucide-react";
import { lazy, Suspense, useEffect } from "react";
import { Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import { applyTheme, getTheme } from "./components/uiStore";
import { watchAuth } from "./data/firebase";
import { LocalBackend } from "./data/localBackend";
import { useSession } from "./data/session";
import { useData } from "./data/store";
import PeoplePage from "./pages/PeoplePage";

const MapPage = lazy(() => import("./pages/MapPage"));
const TimelinePage = lazy(() => import("./pages/TimelinePage"));
const AssistantPage = lazy(() => import("./pages/AssistantPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const SignInPage = lazy(() => import("./pages/SignInPage"));

function Spinner() {
  return (
    <div className="flex h-full min-h-40 items-center justify-center text-zinc-400">
      <Loader2 className="size-6 animate-spin" />
    </div>
  );
}

/** Connects the data store to the right backend for the current mode and user. */
function useBackend() {
  const mode = useSession((s) => s.mode);
  const uid = useSession((s) => s.user?.uid);

  // Auth (firebase mode only)
  useEffect(() => {
    if (mode !== "firebase") return;
    let unsub: (() => void) | undefined;
    let cancelled = false;
    watchAuth((user) => useSession.setState({ user, status: user ? "ready" : "signedOut" }))
      .then((u) => (cancelled ? u() : (unsub = u)))
      .catch((err: Error) => {
        console.error(err);
        useSession.setState({ status: "signedOut" });
      });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [mode]);

  useEffect(() => {
    if (mode === "local") return useData.getState().attach(new LocalBackend());
    if (!uid) return;
    let detach: (() => void) | undefined;
    let cancelled = false;
    void import("./data/firebaseBackend").then(({ FirebaseBackend }) => {
      if (!cancelled) detach = useData.getState().attach(new FirebaseBackend(uid));
    });
    return () => {
      cancelled = true;
      detach?.();
    };
  }, [mode, uid]);
}

export default function App() {
  useBackend();
  const status = useSession((s) => s.status);
  const ready = useData((s) => s.ready);
  const error = useData((s) => s.error);

  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => getTheme() === "system" && applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  if (status === "loading") return <Spinner />;
  if (status === "signedOut")
    return (
      <Suspense fallback={<Spinner />}>
        <SignInPage />
      </Suspense>
    );

  return (
    <Layout>
      {error && (
        <div className="bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">Couldn't load your data: {error}</div>
      )}
      {!ready ? (
        <Spinner />
      ) : (
        <Suspense fallback={<Spinner />}>
          <Routes>
            <Route path="/" element={<Navigate to="/people" replace />} />
            <Route path="/people" element={<PeoplePage />} />
            <Route path="/people/:id" element={<PeoplePage />} />
            <Route path="/map" element={<MapPage />} />
            <Route path="/upcoming" element={<TimelinePage />} />
            <Route path="/timeline" element={<Navigate to="/upcoming" replace />} />
            <Route path="/assistant" element={<AssistantPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/people" replace />} />
          </Routes>
        </Suspense>
      )}
    </Layout>
  );
}
