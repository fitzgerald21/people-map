import { X } from "lucide-react";
import { useEffect } from "react";
import { useLocation } from "react-router";
import { useChat } from "../ai/chat";
import { AssistantPanel } from "./AssistantPanel";

/** Slide-over assistant used by the quick-capture bar, so you never lose your place. */
export function AssistantDrawer() {
  const open = useChat((s) => s.open);
  const setOpen = useChat((s) => s.setOpen);
  const { pathname } = useLocation();
  const onAssistantPage = pathname.startsWith("/assistant");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open || onAssistantPage) return null;
  return (
    <>
      <div className="animate-fade-in fixed inset-0 z-40 bg-zinc-950/20 md:hidden" onClick={() => setOpen(false)} />
      <aside className="animate-slide-left fixed inset-x-0 bottom-0 z-40 flex h-[78dvh] flex-col rounded-t-3xl border-zinc-200 bg-zinc-50 shadow-2xl md:inset-y-3 md:right-3 md:left-auto md:h-auto md:w-[420px] md:rounded-3xl md:border dark:border-zinc-800 dark:bg-zinc-950">
        <button
          onClick={() => setOpen(false)}
          className="icon-btn absolute top-2 right-2 z-10"
          aria-label="Close assistant"
        >
          <X className="size-5" />
        </button>
        <AssistantPanel inDrawer />
      </aside>
    </>
  );
}
