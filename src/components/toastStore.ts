import { create } from "zustand";

export interface Toast {
  id: number;
  message: string;
  tone: "info" | "success" | "error";
  action?: { label: string; run: () => void };
  duration: number;
}

interface ToastState {
  toasts: Toast[];
  dismiss(id: number): void;
}

let seq = 0;

export const useToasts = create<ToastState>((set) => ({
  toasts: [],
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function toast(
  message: string,
  opts: { tone?: Toast["tone"]; action?: Toast["action"]; duration?: number } = {},
) {
  const t: Toast = {
    id: ++seq,
    message,
    tone: opts.tone ?? "info",
    action: opts.action,
    duration: opts.duration ?? (opts.action ? 7000 : 3500),
  };
  useToasts.setState((s) => ({ toasts: [...s.toasts.slice(-3), t] }));
  setTimeout(() => useToasts.getState().dismiss(t.id), t.duration);
  return t.id;
}
