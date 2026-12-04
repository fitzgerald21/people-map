import { ArrowUp, Loader2, Mic, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useChat } from "../ai/chat";
import { useAISettings, voiceReadiness } from "../ai/settings";
import { transcribe } from "../ai/transcribe";
import { cx } from "../lib/util";
import { toast } from "./toastStore";
import { useLiveVoice } from "./useLiveVoice";
import { useRecorder } from "./useRecorder";

const PLACEHOLDERS = [
  "I just met Sally, she's Jake's friend from yoga…",
  "What's Adam's son's name?",
  "Emma got a new job at Google as a designer",
  "Mike and Lisa are expecting a baby in June",
];

/**
 * Text + voice input for the assistant. Used as the global quick-capture bar
 * and inside the assistant panel.
 */
export function Composer({ autoFocus, compact, onSent }: { autoFocus?: boolean; compact?: boolean; onSent?: () => void }) {
  // The draft is shared, so it survives switching screens.
  const text = useChat((s) => s.draft);
  const setText = useChat((s) => s.setDraft);
  const busy = useChat((s) => s.busy);
  const send = useChat((s) => s.send);
  const stopChat = useChat((s) => s.stop);
  const rec = useRecorder({ onAutoStop: (blob) => void handleAudio(blob) });
  const engine = useAISettings((s) => s.voiceEngine);
  const live = useLiveVoice({
    onAutoStop: (t) => finishLive(t),
    onError: (msg, soFar) => {
      // Keep whatever was heard so nothing is lost.
      if (soFar) {
        const d = useChat.getState().draft.trim();
        setText(d ? `${d} ${soFar}` : soFar);
      }
      toast(msg, { tone: "error" });
    },
  });
  // Grow the box to fit its text: while typing, and when it comes back with a draft in it
  // (switching tabs), or after voice drops words in.
  const recOn = rec.state !== "idle";
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text, recOn, live.state]);
  const liveBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = liveBox.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [live.text]);
  const ta = useRef<HTMLTextAreaElement>(null);
  const [placeholder] = useState(() =>
    window.innerWidth < 640 ? "Tell me about someone, or ask…" : PLACEHOLDERS[Math.floor(Math.random() * PLACEHOLDERS.length)]!,
  );

  const submit = (value = text, via: "text" | "voice" = "text") => {
    if (!value.trim() || busy) return;
    void send(value, via);
    setText("");
    onSent?.();
  };

  const handleAudio = async (blob: Blob | null) => {
    if (!blob || blob.size < 1200) {
      rec.setState("idle");
      toast("Didn't catch that — hold on a bit longer.");
      return;
    }
    try {
      const transcript = await transcribe(blob);
      rec.setState("idle");
      if (!transcript) {
        toast("Didn't catch any words.");
        return;
      }
      if (useAISettings.getState().voiceAutoSend) submit(transcript, "voice");
      else {
        const t = useChat.getState().draft;
        setText(t ? `${t} ${transcript}` : transcript);
        ta.current?.focus();
      }
    } catch (err) {
      rec.setState("idle");
      // Keep the recording so a long ramble isn't lost to a network blip.
      toast(`${(err as Error).message} Your recording was kept.`, {
        tone: "error",
        duration: 60_000,
        action: {
          label: "Retry",
          run: () => {
            rec.setState("processing");
            void handleAudio(blob);
          },
        },
      });
    }
  };

  /** Live dictation finished: send it (with anything typed first), or leave it in the box to edit. */
  const finishLive = (spoken: string) => {
    if (!spoken) {
      toast("Didn't catch any words.");
      return;
    }
    const d = useChat.getState().draft.trim();
    const all = d ? `${d} ${spoken}` : spoken;
    if (useAISettings.getState().voiceAutoSend) submit(all, "voice");
    else {
      setText(all);
      requestAnimationFrame(() => ta.current?.focus());
    }
  };

  const toggleMic = async () => {
    if (live.state === "live") {
      finishLive(await live.stop());
      return;
    }
    if (rec.state === "recording") {
      await handleAudio(await rec.stop());
      return;
    }
    const notReady = voiceReadiness(useAISettings.getState());
    if (notReady) {
      toast(notReady, { tone: "error" });
      return;
    }
    try {
      if (useAISettings.getState().voiceEngine === "assemblyai") await live.start();
      else await rec.start();
    } catch (err) {
      const e = err as Error;
      toast(e.name === "NotAllowedError" ? "Microphone permission was denied." : e.message, { tone: "error" });
    }
  };

  const liveOn = live.state !== "idle";
  const recording = rec.state === "recording" || live.state === "live" || live.state === "connecting";
  const processing = rec.state === "processing" || live.state === "finishing" || live.state === "connecting";
  const secs = Math.floor((liveOn ? live.elapsed : rec.elapsed) / 1000);
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  return (
    <div
      className={cx(
        "flex items-end gap-1.5 rounded-2xl border bg-white p-1.5 shadow-sm transition dark:bg-zinc-900",
        recording ? "border-red-400 ring-4 ring-red-500/15" : "border-zinc-200 focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-500/10 dark:border-zinc-800",
      )}
    >
      {liveOn ? (
        // Live dictation: the words appear as you talk; the grey part is still being worked out.
        <div className="flex min-h-9 min-w-0 flex-1 items-start gap-2.5 py-2 pl-2 text-sm">
          <span className="relative mt-1 flex size-3 shrink-0" aria-hidden>
            <span className="absolute inline-flex size-full rounded-full bg-red-400 opacity-60 transition-transform duration-100" style={{ transform: `scale(${1 + live.level * 1.6})` }} />
            <span className="relative inline-flex size-3 rounded-full bg-red-500" />
          </span>
          <div ref={liveBox} className="scrollbar-thin max-h-40 min-w-0 flex-1 overflow-y-auto leading-relaxed break-words" aria-live="polite">
            {text.trim() && <span>{text.trim()} </span>}
            {live.text.final && <span>{live.text.final} </span>}
            {live.text.partial && <span className="text-zinc-400 dark:text-zinc-500">{live.text.partial}</span>}
            {!live.text.final && !live.text.partial && (
              <span className="text-zinc-400">{live.state === "connecting" ? "Connecting…" : live.state === "finishing" ? "Finishing…" : "Listening… go ahead and talk"}</span>
            )}
          </div>
          <span className="mt-0.5 shrink-0 text-xs text-zinc-400 tabular-nums">{clock}</span>
          <button className="icon-btn -my-1 size-8 shrink-0" onClick={live.cancel} aria-label="Cancel recording">
            <X className="size-4" />
          </button>
        </div>
      ) : recording ? (
        <div className="flex min-h-9 flex-1 items-center gap-3 px-2 text-sm">
          <span className="relative flex size-3">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex size-3 rounded-full bg-red-500" />
          </span>
          <span className="font-medium tabular-nums">{clock}</span>
          <span className="flex h-6 flex-1 items-center gap-0.5 overflow-hidden" aria-hidden>
            {Array.from({ length: 24 }, (_, i) => (
              <span
                key={i}
                className="w-1 rounded-full bg-red-400/80 transition-[height] duration-75"
                style={{ height: `${Math.max(12, Math.min(100, rec.level * 100 * (0.5 + Math.abs(Math.sin(i * 1.7 + rec.elapsed / 180)))))}%` }}
              />
            ))}
          </span>
          <button className="icon-btn size-8" onClick={rec.cancel} aria-label="Cancel recording">
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <textarea
          ref={ta}
          rows={1}
          autoFocus={autoFocus}
          value={processing ? "Transcribing…" : text}
          disabled={processing}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={compact ? "Tell me about someone, or ask…" : placeholder}
          className="scrollbar-thin max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-zinc-400 disabled:text-zinc-400"
          aria-label="Message the assistant"
        />
      )}
      <button
        type="button"
        onClick={toggleMic}
        disabled={processing || busy}
        className={cx(
          "inline-flex size-9 shrink-0 items-center justify-center rounded-xl transition",
          recording ? "bg-red-500 text-white hover:bg-red-600" : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-white",
        )}
        aria-label={recording ? "Stop and send" : "Record voice"}
        title={recording ? "Stop" : engine === "assemblyai" ? "Talk: words appear as you speak" : "Talk instead of typing"}
      >
        {processing ? <Loader2 className="size-4 animate-spin" /> : recording ? <Square className="size-3.5 fill-current" /> : <Mic className="size-[18px]" />}
      </button>
      {busy ? (
        <button
          type="button"
          onClick={stopChat}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
          aria-label="Stop"
        >
          <Square className="size-3.5 fill-current" />
        </button>
      ) : (
        !recording && (
          <button
            type="button"
            onClick={() => submit()}
            disabled={!text.trim() || processing}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white transition hover:bg-brand-700 disabled:bg-zinc-200 disabled:text-zinc-400 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-600"
            aria-label="Send"
          >
            <ArrowUp className="size-[18px]" />
          </button>
        )
      )}
    </div>
  );
}
