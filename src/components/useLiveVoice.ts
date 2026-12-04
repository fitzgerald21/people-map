import { useCallback, useEffect, useRef, useState } from "react";
import { startLive, type LiveSession, type LiveText } from "../ai/live";
import { MAX_MS } from "./useRecorder";

export type LiveState = "idle" | "connecting" | "live" | "finishing";

/** Live dictation: words appear while you talk (AssemblyAI streaming). */
export function useLiveVoice(opts: { onAutoStop: (text: string) => void; onError: (message: string, textSoFar: string) => void }) {
  const cb = useRef(opts);
  cb.current = opts;
  const [state, setState] = useState<LiveState>("idle");
  const [text, setText] = useState<LiveText>({ final: "", partial: "" });
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const session = useRef<LiveSession | null>(null);
  const timers = useRef<{ tick?: ReturnType<typeof setInterval>; max?: ReturnType<typeof setTimeout> }>({});

  const clearTimers = () => {
    clearInterval(timers.current.tick);
    clearTimeout(timers.current.max);
  };

  const stop = useCallback(async () => {
    const s = session.current;
    session.current = null;
    clearTimers();
    if (!s) return "";
    setState("finishing");
    try {
      return await s.stop();
    } finally {
      setState("idle");
      setLevel(0);
    }
  }, []);

  const start = useCallback(async () => {
    if (session.current) return;
    setText({ final: "", partial: "" });
    setElapsed(0);
    setState("connecting");
    try {
      const s = await startLive({
        onText: setText,
        onLevel: setLevel,
        onError: (msg, soFar) => {
          session.current = null;
          clearTimers();
          setState("idle");
          setLevel(0);
          cb.current.onError(msg, soFar);
        },
      });
      session.current = s;
      setState("live");
      const t0 = performance.now();
      timers.current.tick = setInterval(() => setElapsed(performance.now() - t0), 250);
      timers.current.max = setTimeout(() => void stop().then((t) => cb.current.onAutoStop(t)), MAX_MS);
    } catch (err) {
      setState("idle");
      throw err;
    }
  }, [stop]);

  const cancel = useCallback(() => {
    session.current?.cancel();
    session.current = null;
    clearTimers();
    setState("idle");
    setLevel(0);
  }, []);

  useEffect(
    () => () => {
      session.current?.cancel();
      clearTimers();
    },
    [],
  );

  return { state, text, level, elapsed, start, stop, cancel };
}
