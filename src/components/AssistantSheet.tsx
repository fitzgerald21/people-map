import { ChevronDown, Loader2, Maximize2, Sparkles, X } from "lucide-react";
import { useNavigate } from "react-router";
import { useChat } from "../ai/chat";
import { cx } from "../lib/util";
import { MessageList } from "./AssistantPanel";

/**
 * The conversation floating over whatever screen you're on (the map included), so you can
 * keep looking around while the assistant works. You type in the box at the top of the screen.
 */
export function AssistantSheet() {
  const sheet = useChat((s) => s.sheet);
  const setSheet = useChat((s) => s.setSheet);
  const busy = useChat((s) => s.busy);
  const last = useChat((s) => s.messages.findLast((m) => m.role === "assistant"));
  const navigate = useNavigate();
  if (sheet === "closed") return null;

  if (sheet === "min") {
    const line = busy ? "Working on it…" : last?.status === "error" ? last.error : last?.text.split("\n").find(Boolean) || "Assistant";
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-16 z-30 flex justify-center px-3">
        <div className="pointer-events-auto flex max-w-md min-w-0 items-center gap-1 rounded-full bg-white/95 py-1 pr-1 pl-3 text-sm shadow-lg ring-1 ring-zinc-200 backdrop-blur dark:bg-zinc-900/95 dark:ring-zinc-700">
          <button className="flex min-w-0 items-center gap-2 py-1" onClick={() => setSheet("open")} aria-label="Show the conversation">
            {busy ? <Loader2 className="size-4 shrink-0 animate-spin text-brand-500" /> : <Sparkles className="size-4 shrink-0 text-brand-500" />}
            <span className="truncate text-zinc-600 dark:text-zinc-300">{line}</span>
          </button>
          <button className="icon-btn size-7 shrink-0" onClick={() => setSheet("closed")} aria-label="Close">
            <X className="size-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex justify-center px-2 pt-2 md:justify-end md:px-4">
      <div
        className={cx(
          "pointer-events-auto flex max-h-[min(46vh,420px)] w-full flex-col overflow-hidden rounded-2xl bg-white/97 shadow-xl ring-1 ring-zinc-200 backdrop-blur md:w-[420px] dark:bg-zinc-900/97 dark:ring-zinc-700",
        )}
      >
        <div className="flex items-center gap-1 border-b border-zinc-100 py-1 pr-1 pl-3 dark:border-zinc-800">
          <button className="flex flex-1 items-center gap-2 py-1 text-left text-sm font-semibold" onClick={() => setSheet("min")}>
            <Sparkles className="size-4 text-brand-500" /> Assistant
            {busy && <Loader2 className="size-3.5 animate-spin text-zinc-400" />}
          </button>
          <button className="icon-btn size-8" onClick={() => navigate("/assistant")} aria-label="Open the full chat" title="Open the full chat">
            <Maximize2 className="size-4" />
          </button>
          <button className="icon-btn size-8" onClick={() => setSheet("min")} aria-label="Minimize" title="Minimize">
            <ChevronDown className="size-4" />
          </button>
          <button className="icon-btn size-8" onClick={() => setSheet("closed")} aria-label="Close" title="Close">
            <X className="size-4" />
          </button>
        </div>
        <MessageList className="px-3 py-3" />
      </div>
    </div>
  );
}
