import { useCallback, useEffect, useRef, useState } from "react";

export type RecorderState = "idle" | "recording" | "processing";

/** Long enough for a proper brain dump; at 32 kbps 20 min is ~5 MB, well under Groq's upload limit. */
export const MAX_MS = 20 * 60_000;

function pickMime() {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const c of candidates) if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) return c;
  return "";
}

/** Microphone recording with a live input level for visual feedback. */
export function useRecorder(opts: { onAutoStop?: (blob: Blob | null) => void } = {}) {
  const onAutoStop = useRef(opts.onAutoStop);
  onAutoStop.current = opts.onAutoStop;
  const [state, setState] = useState<RecorderState>("idle");
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const raf = useRef(0);
  const ctx = useRef<AudioContext | null>(null);
  const resolveStop = useRef<((b: Blob | null) => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const cleanup = useCallback(() => {
    cancelAnimationFrame(raf.current);
    clearTimeout(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void ctx.current?.close().catch(() => {});
    ctx.current = null;
    setLevel(0);
  }, []);

  useEffect(() => cleanup, [cleanup]);

  const start = useCallback(async () => {
    if (rec.current) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Voice recording isn't supported in this browser.");
    const s = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
    });
    stream.current = s;
    const mime = pickMime();
    const r = new MediaRecorder(s, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32_000 });
    chunks.current = [];
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    r.onstop = () => {
      const blob = chunks.current.length ? new Blob(chunks.current, { type: r.mimeType || mime || "audio/webm" }) : null;
      rec.current = null;
      cleanup();
      if (resolveStop.current) resolveStop.current(blob);
      else onAutoStop.current?.(blob); // hit the max duration
      resolveStop.current = null;
    };
    rec.current = r;
    r.start(250);
    setState("recording");
    const t0 = performance.now();

    try {
      const ac = new AudioContext();
      ctx.current = ac;
      const analyser = ac.createAnalyser();
      analyser.fftSize = 512;
      ac.createMediaStreamSource(s).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        setElapsed(performance.now() - t0);
        raf.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      /* level meter is optional */
    }
    timer.current = setTimeout(() => {
      if (!rec.current) return;
      setState("processing");
      rec.current.stop();
    }, MAX_MS);
  }, [cleanup]);

  /** Stop and get the audio. */
  const stop = useCallback(() => {
    return new Promise<Blob | null>((resolve) => {
      if (!rec.current) return resolve(null);
      resolveStop.current = resolve;
      setState("processing");
      rec.current.stop();
    });
  }, []);

  const cancel = useCallback(() => {
    if (rec.current) {
      resolveStop.current = null;
      rec.current.onstop = null;
      rec.current.stop();
      rec.current = null;
    }
    cleanup();
    setState("idle");
  }, [cleanup]);

  return { state, setState, level, elapsed, start, stop, cancel };
}
