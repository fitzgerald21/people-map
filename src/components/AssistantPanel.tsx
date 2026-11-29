import { AlertCircle, Loader2, Mic, RotateCcw, Settings, Sparkles, Undo2 } from "lucide-react";
import { Fragment, useEffect, useRef, type ReactNode } from "react";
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

export function AssistantPanel({ autoFocus, inDrawer }: { autoFocus?: boolean; inDrawer?: boolean }) {
  const messages = useChat((s) => s.messages);
  const reset = useChat((s) => s.reset);
  const send = useChat((s) => s.send);
  const settings = useAISettings();
  const notReady = aiReadiness(settings);
  const scroller = useRef<HTMLDivElement>(null);
  const last = messages[messages.length - 1];

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, last?.text, last?.changes.length]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={cx("flex items-center justify-between px-4 pt-3 pb-2", inDrawer && "pr-12")}>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-brand-500" /> Assistant
          <span className="font-normal text-zinc-400">· {PROVIDERS[settings.provider].label}</span>
        </div>
        {messages.length > 0 && (
          <button className="btn-ghost px-2 py-1 text-xs" onClick={reset}>
            <RotateCcw className="size-3.5" /> New chat
          </button>
        )}
      </div>
      <div ref={scroller} className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-2">
        {messages.length === 0 && (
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
            <div className="mt-5 space-y-2 text-left">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => void send(ex)}
                  className="block w-full rounded-xl border border-zinc-200 px-3 py-2 text-left text-sm text-zinc-600 transition hover:border-brand-300 hover:bg-brand-50/50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-brand-500/40 dark:hover:bg-brand-500/5"
                >
                  “{ex}”
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m) => (m.role === "user" ? <UserBubble key={m.id} m={m} /> : <AssistantBubble key={m.id} m={m} />))}
      </div>
      <div className="pb-safe px-3 pt-2 pb-3">
        <Composer autoFocus={autoFocus} compact />
      </div>
    </div>
  );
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
            {!m.undone && m.status !== "streaming" && (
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
