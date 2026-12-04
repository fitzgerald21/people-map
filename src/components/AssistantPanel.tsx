import { AlertCircle, ArrowLeft, History, Loader2, Mic, Settings, Sparkles, SquarePen, Trash2, Undo2 } from "lucide-react";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useChat, type ChatMessage } from "../ai/chat";
import { aiReadiness, PROVIDERS, useAISettings } from "../ai/settings";
import { cx, plural } from "../lib/util";
import { ChangeList } from "./ChangeList";
import { Composer } from "./Composer";

const EXAMPLES = [
  "I just met Sally, she's Jake Freeman's friend from yoga. She has a kid named Jack and a husband named Adam. They're going on a ski trip in March.",
  "Who do I know that works in healthcare?",
  "My sister Kate's birthday is April 12 and she's allergic to shellfish",
  "What's coming up for people in the next few months?",
];

export function AssistantPanel({ autoFocus }: { autoFocus?: boolean }) {
  const messages = useChat((s) => s.messages);
  const history = useChat((s) => s.history);
  const reset = useChat((s) => s.reset);
  const settings = useAISettings();
  const [showHistory, setShowHistory] = useState(false);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-2">
        <div className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 shrink-0 text-brand-500" /> {showHistory ? "Earlier chats" : "Assistant"}
          {!showHistory && <span className="truncate font-normal text-zinc-400">· {PROVIDERS[settings.provider].label}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {showHistory ? (
            <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setShowHistory(false)}>
              <ArrowLeft className="size-3.5" /> Back
            </button>
          ) : (
            <>
              {history.length > 0 && (
                <button className="btn-ghost px-2 py-1 text-xs" onClick={() => setShowHistory(true)}>
                  <History className="size-3.5" /> Earlier chats
                </button>
              )}
              {messages.length > 0 && (
                <button className="btn-ghost px-2 py-1 text-xs" onClick={reset}>
                  <SquarePen className="size-3.5" /> New
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {showHistory ? (
        <ChatHistory onOpened={() => setShowHistory(false)} />
      ) : (
        <>
          <MessageList className="px-4 py-2" empty={<EmptyState />} />
          <div className="pb-safe px-3 pt-2 pb-3">
            <Composer autoFocus={autoFocus} compact />
          </div>
        </>
      )}
    </div>
  );
}

function EmptyState() {
  const settings = useAISettings();
  const notReady = aiReadiness(settings);
  return (
    <div className="mx-auto max-w-md py-6 text-center">
      <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
        <Sparkles className="size-6" />
      </div>
      <h3 className="font-semibold">Tell me about people. Ask me anything.</h3>
      <p className="mt-1 text-sm text-zinc-500">
        Type or tap <Mic className="inline size-3.5" /> and talk. I'll add people, connect them, and remember the details.
      </p>
      {notReady && (
        <Link to="/settings" className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
          <Settings className="size-4" /> {notReady}
        </Link>
      )}
      {/* Just ideas of what to say: not buttons, so nobody adds a made-up Sally by accident. */}
      <div className="mt-6 text-left">
        <div className="mb-2 text-xs font-medium text-zinc-400">Things you could say</div>
        <ul className="space-y-1.5 text-sm text-zinc-500 italic dark:text-zinc-400">
          {EXAMPLES.map((ex) => (
            <li key={ex} className="border-l-2 border-zinc-200 pl-3 dark:border-zinc-700">
              “{ex}”
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The conversation, scrolled to the newest message. */
export function MessageList({ className, empty }: { className?: string; empty?: ReactNode }) {
  const messages = useChat((s) => s.messages);
  const scroller = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, last?.text, last?.changes.length]);

  return (
    <div ref={scroller} className={cx("scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto", className)}>
      {messages.length === 0 && empty}
      {messages.map((m) => (m.role === "user" ? <UserBubble key={m.id} m={m} /> : <AssistantBubble key={m.id} m={m} />))}
    </div>
  );
}

function ChatHistory({ onOpened }: { onOpened: () => void }) {
  const history = useChat((s) => s.history);
  const openChat = useChat((s) => s.openChat);
  const deleteChat = useChat((s) => s.deleteChat);
  const [confirming, setConfirming] = useState<string | null>(null);
  if (!history.length) return <p className="px-4 py-6 text-center text-sm text-zinc-500">No earlier chats yet.</p>;
  return (
    <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
      {history.map((c) => {
        const saved = c.messages.reduce((n, m) => n + (m.undone ? 0 : m.changes.length), 0);
        return (
          <div key={c.id} className="group flex items-center gap-1 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800/60">
            <button
              className="min-w-0 flex-1 px-3 py-2.5 text-left"
              onClick={() => {
                openChat(c.id);
                onOpened();
              }}
            >
              <div className="truncate text-sm font-medium">{c.title}</div>
              <div className="text-xs text-zinc-400">
                {when(c.updatedAt)} · {plural(c.messages.filter((m) => m.role === "user").length, "message")}
                {saved > 0 && ` · ${plural(saved, "change")} saved`}
              </div>
            </button>
            {confirming === c.id ? (
              <span className="flex shrink-0 items-center gap-1 pr-2">
                <button className="rounded-lg bg-red-600 px-2 py-1 text-xs font-medium text-white" onClick={() => deleteChat(c.id)}>
                  Delete
                </button>
                <button className="rounded-lg px-2 py-1 text-xs text-zinc-500" onClick={() => setConfirming(null)}>
                  Keep
                </button>
              </span>
            ) : (
              <button className="icon-btn mr-1 size-8 shrink-0 text-zinc-400" aria-label="Delete chat" onClick={() => setConfirming(c.id)}>
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
        );
      })}
      <p className="px-3 pt-3 text-xs text-zinc-400">Chats are saved on this device. Deleting a chat doesn't undo anything it saved.</p>
    </div>
  );
}

function when(t: number) {
  const d = new Date(t);
  const today = new Date();
  const days = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (days === 0) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { month: "short", day: "numeric", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
}

function UserBubble({ m }: { m: ChatMessage }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-600 px-3.5 py-2 text-sm whitespace-pre-wrap text-white">
        {m.via === "voice" && <Mic className="mr-1 mb-0.5 inline size-3.5 opacity-70" />}
        {m.text}
      </div>
    </div>
  );
}

function AssistantBubble({ m }: { m: ChatMessage }) {
  const undo = useChat((s) => s.undo);
  const thinking = m.status === "streaming" && !m.text;
  return (
    <div className="flex max-w-[92%] flex-col gap-2">
      {m.activity.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {dedupe(m.activity.map((a) => a.label)).map((label) => (
            <span key={label} className="chip bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
              {label}
            </span>
          ))}
        </div>
      )}
      {(m.text || thinking) && (
        <div className="rounded-2xl rounded-bl-md bg-white px-3.5 py-2 text-sm shadow-sm ring-1 ring-zinc-200/70 dark:bg-zinc-800/60 dark:ring-zinc-700/50">
          {thinking ? (
            <span className="flex items-center gap-2 text-zinc-400">
              <Loader2 className="size-3.5 animate-spin" /> Thinking…
            </span>
          ) : (
            <RichText text={m.text} />
          )}
        </div>
      )}
      {m.changes.length > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5 dark:border-emerald-500/20 dark:bg-emerald-500/5">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              {m.undone ? "Undone" : `Saved ${plural(m.changes.length, "change")}`}
            </span>
            {!m.undone && m.status !== "streaming" && m.undo.length > 0 && (
              <button onClick={() => undo(m.id)} className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-white">
                <Undo2 className="size-3.5" /> Undo
              </button>
            )}
          </div>
          <ChangeList changes={m.changes} dimmed={m.undone} />
        </div>
      )}
      {m.status === "error" && (
        <div className="flex items-start gap-2 rounded-2xl bg-red-50 px-3.5 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>
            {m.error}{" "}
            {m.errorHint === "settings" && (
              <Link to="/settings" className="font-medium underline">
                Open settings
              </Link>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

function dedupe(xs: string[]) {
  return [...new Set(xs)];
}

/** Minimal, safe markdown: paragraphs, bullet lists, **bold**. */
function RichText({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-2 leading-relaxed">
      {blocks.map((b, i) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
          return (
            <ul key={i} className="list-disc space-y-0.5 pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className={cx("whitespace-pre-wrap")}>
            {inline(b)}
          </p>
        );
      })}
    </div>
  );
}

function inline(s: string): ReactNode {
  const parts = s.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <Fragment key={i}>{p}</Fragment>,
  );
}
