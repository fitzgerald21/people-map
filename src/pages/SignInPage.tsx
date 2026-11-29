import { Loader2 } from "lucide-react";
import { useState } from "react";
import { friendlyAuthError, sendPasswordReset, signInWithEmail, signInWithGoogle } from "../data/firebase";
import { useSession } from "../data/session";

export default function SignInPage() {
  const setMode = useSession((s) => s.setMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [create, setCreate] = useState(false);
  const [busy, setBusy] = useState<"google" | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const run = async (kind: "google" | "email", fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-brand-50 to-zinc-50 p-4 dark:from-zinc-900 dark:to-zinc-950">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="mx-auto mb-4 size-16 rounded-2xl shadow-lg" />
          <h1 className="text-2xl font-bold tracking-tight">People Map</h1>
          <p className="mt-1 text-sm text-zinc-500">Remember everyone in your life.</p>
        </div>
        <div className="card space-y-4 p-6">
          <button className="btn-secondary w-full py-2.5" disabled={!!busy} onClick={() => run("google", signInWithGoogle)}>
            {busy === "google" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <svg className="size-4" viewBox="0 0 48 48" aria-hidden>
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
                <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
              </svg>
            )}
            Continue with Google
          </button>
          <div className="flex items-center gap-3 text-xs text-zinc-400">
            <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" /> or <span className="h-px flex-1 bg-zinc-200 dark:bg-zinc-800" />
          </div>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run("email", () => signInWithEmail(email, password, create));
            }}
          >
            <input className="input" type="email" autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <input
              className="input"
              type="password"
              autoComplete={create ? "new-password" : "current-password"}
              placeholder="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
            />
            <button className="btn-primary w-full py-2.5" disabled={!!busy}>
              {busy === "email" && <Loader2 className="size-4 animate-spin" />}
              {create ? "Create account" : "Sign in"}
            </button>
          </form>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          {info && <p className="text-sm text-emerald-600">{info}</p>}
          <div className="flex justify-between text-xs">
            <button className="text-brand-600 hover:underline dark:text-brand-400" onClick={() => setCreate((c) => !c)}>
              {create ? "Have an account? Sign in" : "New here? Create an account"}
            </button>
            {!create && (
              <button
                className="text-zinc-500 hover:underline"
                onClick={() =>
                  email
                    ? run("email", async () => {
                        await sendPasswordReset(email);
                        setInfo("Password reset email sent.");
                      })
                    : setError("Enter your email first.")
                }
              >
                Forgot password?
              </button>
            )}
          </div>
        </div>
        <button className="mt-4 w-full text-center text-xs text-zinc-500 hover:underline" onClick={() => setMode("local")}>
          Use without an account (saved on this device only)
        </button>
      </div>
    </div>
  );
}
