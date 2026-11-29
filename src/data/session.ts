import { create } from "zustand";
import { isFirebaseConfigured, type SessionUser } from "./firebase";

export type Mode = "local" | "firebase";
const MODE_KEY = "pm:mode";

function initialMode(): Mode {
  if (!isFirebaseConfigured) return "local";
  try {
    return localStorage.getItem(MODE_KEY) === "local" ? "local" : "firebase";
  } catch {
    return "firebase";
  }
}

interface SessionState {
  mode: Mode;
  /** loading: waiting on auth; signedOut: firebase mode without a user */
  status: "loading" | "signedOut" | "ready";
  user: SessionUser | null;
  setMode(mode: Mode): void;
}

export const useSession = create<SessionState>((set) => ({
  mode: initialMode(),
  status: initialMode() === "local" ? "ready" : "loading",
  user: null,
  setMode(mode) {
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      /* ignore */
    }
    set({ mode, status: mode === "local" ? "ready" : "loading" });
  },
}));
