import { CheckCircle2, Info, XCircle } from "lucide-react";
import { createPortal } from "react-dom";
import { cx } from "../lib/util";
import { useToasts } from "./toastStore";

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="animate-slide-up pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-xl dark:bg-zinc-100 dark:text-zinc-900"
        >
          {t.tone === "success" && <CheckCircle2 className="size-4 shrink-0 text-emerald-400 dark:text-emerald-600" />}
          {t.tone === "error" && <XCircle className="size-4 shrink-0 text-red-400 dark:text-red-600" />}
          {t.tone === "info" && <Info className="size-4 shrink-0 text-zinc-400 dark:text-zinc-500" />}
          <span className="min-w-0 flex-1">{t.message}</span>
          {t.action && (
            <button
              className={cx("shrink-0 font-semibold text-brand-300 hover:text-brand-200 dark:text-brand-600")}
              onClick={() => {
                t.action!.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>,
    document.body,
  );
}
